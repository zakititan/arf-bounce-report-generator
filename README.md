# ARF & Bounce Report Generator

A lightweight, zero-dependency internal tool for generating structured ARF (Abuse Reporting Format) complaint reports and email bounce unblock reports. Built as a single-page app and deployed on Vercel.

---

## Features

### Report Generation
- **ARF Report** — captures complaint count, email content type, screenshots, and assurances
- **Bounce Report** — handles CSV bounce list upload, bounce count, domain checks, and assurances
- **Inline screenshots** — attached images are rendered directly inside the output section with divider labels and numbered filenames; included as labelled filenames in the clipboard copy
- **Assurance screenshots** — separate screenshot upload zones for ARF and Bounce assurance evidence, rendered inline in the output alongside email screenshots
- **Paste screenshots on hover** — hover over any upload zone and press `Ctrl+V` to paste clipboard images directly into that zone; no click-to-focus required
- **One-click copy** — copies the full formatted report (including screenshot labels) to clipboard with a "Copied ✓" visual confirmation
- **Rich clipboard with images** — copies both `text/plain` and `text/html` to the clipboard; the HTML version uses monospace font (`DM Mono`) so pasting into email clients, Word, or Google Docs renders the report in monospace; when screenshots are attached, embedded `<img>` tags are included
- **Report type pill + timestamp** — each generated report shows a coloured report type badge (ARF/Bounce/Abuse) and a "Generated:" timestamp, with a brief accent flash on the output area so generation is unmistakable
- **Scannable output actions** — Create TAE JIRA (ticket icon), Unsuspend (unlock icon), and Log to Sheet (table icon) buttons carry distinct icons across all panels
- **Keyboard shortcut** — `Ctrl`/`Cmd` + `Enter` generates the report for whichever panel is currently active
- **Confirm before clear** — clearing any panel requires confirmation to prevent accidental data loss
- **Clear all panels** — a "Clear all" button in the top-right header (next to the theme toggle) wipes ARF, Bounce, IP Spike, Abuse Suspension, and Direct Unsuspend in one go behind a single confirmation

### Domain Lookup
- **Auto WHOIS lookup** — fetches domain creation date and age via RDAP (Registration Data Access Protocol); falls back to [whoisjson.com](https://whoisjson.com) if RDAP fails
- **Website Check** — classifies the domain as *Valid Website* or *No website* via a serverless function; supports SPA shell detection for JS-heavy sites
- **DKIM Check** — detects Titan and Neo DKIM selectors (`titan`, `titan1`–`titan9`, `neo`, `neo1`–`neo9`) via DNS lookup; returns `"Set"` when any selector matches and `"Not Set"` when none do
- **Lookup debounce** — 1-second debounce prevents API spam from rapid button clicks or CSV auto-triggers
- **Stale cache invalidation** — editing the domain input immediately clears the cached WHOIS result and hides the result card
- **Per-panel generate gating** — the Generate button is disabled only while *that panel's own* lookup is in-flight; the other panel remains unaffected
- **Progress stepper** — numbered steps (1/2/3) with pulse animation, checkmark on completion, and shine effect on connectors
- **Domain age color coding** — age display is colour-coded: red for <30 days, amber for 30–180 days, green for 180+ days
- **Collapsible result card** — domain lookup results show a summary line by default; click to expand/collapse details
- **Skeleton shimmer** — pulsing placeholder bars replace "checking…" text while website/DKIM results load
- **Data source indicator** — domain lookup results show whether the age data was fetched from RDAP or WhoisJSON (fallback)

### CSV (Bounce Panel)
- **Drag-and-drop or file picker** upload of `.csv` bounce lists
- **Automatic row count** with a `< 40` / `≥ 40` threshold badge
- **Date range display** — the `from`/`to` dates extracted from the CSV's first column (used by the User Agent link) are shown in the CSV result card so parsing correctness is visible at a glance
- **Auto-detect domain from CSV** — domain is read from the 2nd column (index 1) of the first data row, falling back to the 3rd column (index 2); lookup fires automatically
- **Account auto-fill** — the Account field is pre-filled with the raw column 2 value (email or domain) if all rows share the same column 2 value; otherwise falls back to the sanitised domain
- Header row is always excluded from the bounce count

### UX & Polish
- **Visual design system** — per-panel accent colors (ARF teal, Bounce amber, IP Spike violet, Abuse red) tint the active tab underline, panel-title dot, and report-type pill; layered panel elevation with inset highlights; concave inputs with hover tints; gradient primary buttons with sheen sweep and pressed states; uppercase mini-headers with hairline rules on Domain Lookup/Assurances/upload sections; accent bars on result cards; expanded sidebar navigation (slims to an icon rail at medium widths, collapses to a top tab strip on small screens) with a two-column panel-body grid on wide screens; toast type icons; harmonized 2px icon strokes; one-shot page entrance animation; validation banner shake; assurance-chip pop; modal step rail; version chip in the footer; gradient favicon badge
- **Dark-mode pop** — deepened void background (`#0a0a09`) with visibly lifted surfaces and a brighter text ramp (`#e6e4df`); triple-tone aurora glow (teal crown, violet upper-right, bottom-left bloom) beneath a 3% film-grain texture that kills gradient banding; glow language throughout — active tab underline, panel-title dots, primary/lookup button hovers, input focus bloom, and color-matched toast shadows all cast soft halos; terminal-style report boxes (darker than their surroundings, inline screenshots dimmed); translucent blurred sticky topbar; teal-tinted panel top edge
- **Report output presentation** — unified pill + timestamp meta row, per-panel accent top-strip on the report box, clipboard-icon Copy button whose ✓ feedback preserves the icon, and ↗ affordance arrows on all external tool links
- **Email → domain sanitisation** — pasting or typing a full email address (`user@example.com`) in the domain field automatically strips the local-part to `example.com`; also strips `http(s)://`, trailing paths, and ports
- **Account field sanitisation** — the Account field sanitises pasted input: domain-like values get HTML/protocol stripping and control char removal; email addresses (containing `@`) pass through untouched; rewriting only happens when the value actually changes and the caret position is preserved while typing
- **Auto-lookup on paste** — pasting a domain or email into either panel's domain field automatically fires the WHOIS/Website/DKIM lookup without needing to click the Lookup button
- **Dark / Light theme** — respects system preference with a manual toggle; preference is persisted to `localStorage` with a smooth 250ms crossfade transition; the login page honours the persisted theme too (no white flash for dark-mode users) and now has its own toggle
- **Native-control theming** — `color-scheme` is declared per theme so select dropdowns, number spinners, autofill, and scrollbars render correctly in dark mode; scrollbars and text selection are themed to match the accent
- **Theme-colored browser chrome** — `<meta name="theme-color">` variants keep mobile browser UI in sync with light/dark
- **Draft autosave** — form inputs, selects, textareas, and assurance/suboption toggle states are saved per-panel to `localStorage` (`rg_draft_*`, debounced 300ms) and restored on refresh, including conditional-field visibility; wiped by the Clear button; screenshots/CSV files are intentionally excluded
- **Region chip** — a small NA/EU pill appears beside each Account field once MX-based region detection runs, making the automation's region decision visible
- **Form ergonomics** — required-field completion counter (`4/7` chip, turns green when complete) in each generate bar; single-line inputs capped at a readable width; auto-growing "Other assurance" note field; long filenames/error summaries ellipsize instead of overflowing
- **Session expiry redirect** — any API call returning HTTP 401 redirects the user to `login.html` instead of failing with a cryptic lookup error
- **Tabbed panel navigation** - all six panels (ARF, Bounce, IP Spike, Abuse Suspension, Direct Unsuspend, Domain Check) are wrapped in a single panel container with a tab bar at the top; only the active panel is visible (with a subtle slide-in transition); selected tab persists across page refreshes via `localStorage`; implements the full ARIA tabs pattern with `tabpanel` roles, roving tabindex, and Arrow/Home/End keyboard navigation
- **Tab status dot** — a green dot appears on a panel's tab once a report has been generated for it (and clears when the panel is cleared), so unfinished work is visible at a glance
- **Ctrl+Enter to generate** — keyboard shortcut for the active panel's generate button (ARF, Bounce, and Abuse Suspension); the shortcut is hinted inline next to the Generate buttons, and paste-to-upload (`hover + Ctrl+V`) is now mentioned on every upload zone
- **Clickable validation errors** — each item in the validation banner is clickable (plus Enter/Space focusable) and jumps straight to the offending field; field highlights and banner items clear live as the user fixes fields, and the banner hides itself when the list empties
- **Double-click protection** — Create TAE JIRA, Create-and-Unsuspend, Unsuspend via AD, and Log to Sheet buttons disable themselves with an inline spinner until the extension reports back (90s safety timeout for JIRA/Unsuspend, 15s for sheet logging), preventing duplicate tickets or duplicate sheet rows
- **Extension download button** — a button in the top-right header opens a modal with step-by-step install instructions and a direct download link for the browser extension; accessible (Escape to close, focus return, keyboard navigation); label hidden on mobile
- **Required field validation** — all required fields are highlighted with inline error messages before generation is allowed
- **Error resilience** — generate functions are wrapped in `try/catch` so unexpected errors surface as a user-facing toast instead of silently failing
- **10-screenshot cap** — excess files are skipped with a descriptive toast; in-flight reads count toward the cap so rapid pastes can't bypass it
- **Toast type differentiation** — toasts carry a `data-type` attribute (success, error, warning, info) for coloured styling
- **Accessible assurance buttons** — assurance toggle buttons use `aria-pressed` to reflect active state for screen readers
- **Decorative SVG hiding** — all decorative icons carry `aria-hidden="true"` to prevent screen reader noise
- **Required field markup** — form fields include `aria-required="true"` for assistive technology
- **XSS-safe validation** — validation error messages use `textContent` instead of `innerHTML` to prevent HTML injection
- **Clipboard API guard** — shows a warning toast if `navigator.clipboard` is unavailable (non-HTTPS or insecure context)
- **Combined age calculation** — `parseAgeToDays` accumulates all units (years + months + days) instead of returning only the first non-null match
- **Print stylesheet** — hides UI chrome (topbar, buttons, upload zones, stepper) when printing and prints only the active panel's content
- **Assurance button subgroups** — assurance buttons are grouped into Email Hygiene and Technical sections with labelled headers
- **Stepper reset on clear** — clicking Clear resets the stepper to step 1
- **Reduced motion support** — respects `prefers-reduced-motion: reduce` by disabling all animations
- **Sticky generate button** — the generate button row sticks to the bottom of the panel on scroll with a frosted-glass backdrop blur
- **Mobile layout** — full-width lookup buttons and vertical stepper on narrow screens
- **Vercel Analytics & Speed Insights** — page view tracking and Core Web Vitals monitoring

### JIRA Integration
- **Create TAE JIRA** — a "Create TAE JIRA" button appears in the bottom action row of ARF, Bounce, and Abuse Suspension output sections; creates the JIRA only (no status change, no Abuse Desk)
- **Create TAE JIRA and Unsuspend** — a second button that creates the JIRA (listing all accounts if multiple, deduped), transitions it to **Done** (transition ID discovered via the API with fallback to `71`), adds a comment "Unsuspended \<accounts\>", then opens one Abuse Desk tab per account
- **REST API creation** — creates JIRA tickets directly via `POST /rest/api/2/issue` using the browser's authenticated session cookies; no API key required; empty reports (no text and no images) are rejected with a clean error instead of filing a blank ticket
- **Image attachments** — screenshot images are decoded from base64 and uploaded as individual attachments via JIRA's attachment API (`POST /rest/api/2/issue/{key}/attachments`); capped at 10 images / 5MB each / 10MB total — over-cap images are skipped and reported in the JIRA row (e.g. `(2 img over size cap)`) instead of failing the upload
- **Prefilled fields** — Project (TAE, `pid=12900`), Issue Type (Task, `id=10902`), Priority (P3, `id=10000`), Summary, Description, Labels, and Zendesk link (`customfield_12211`) are all set automatically
- **Clean JIRA/sheet output** — report type headers (e.g. #ARF, #Bounce) and screenshot filenames are excluded from the JIRA description and Google Sheet log; visual images still render inline in the output
- **Dynamic labels** — ARF reports get the `ARF_unsuspension` label; Bounce reports get `Bounce_unsuspension`; Abuse Suspension reports get `Abuse_unsuspension`
- **Dynamic titles** — ARF: "ARF unsuspension request"; Bounce: "Bounce unsuspension request"; Abuse: "Abuse unsuspension request"
- **Zendesk ticket link (required)** — a "Zendesk Ticket Link" input field appears below Account in both panels; the URL is passed as `customfield_12211` in the JIRA payload; report generation is blocked if empty
- **Auto-transition to Done** — the "Unsuspend" flow transitions the JIRA to Done status via `POST /rest/api/2/issue/{key}/transitions` with ID `71`, then adds a "Unsuspended" comment via `POST /rest/api/2/issue/{key}/comment`
- **Fallback to paste** — if the REST API call fails (auth expired, network error), the report text is stored in `chrome.storage.local` (HTML capped at 500KB — oversized screenshots are dropped with a notice instead of blowing the storage quota) and the user is redirected to JIRA's create page for manual paste; the manual-create URL now also prefills a truncated description (first 2000 chars) alongside the summary/labels
- **Clickable JIRA link** — on success, a toast displays the created JIRA issue key as a clickable link to the ticket
- **Partial-failure surfacing** — if the ticket is created but the Done-transition or "Unsuspended" comment fails, a warning toast says exactly which step failed instead of reporting blanket success
- **Safety gate** — the button shows a warning if no report has been generated yet
- **Browser extension (optional)** — a Chrome extension (`extension/`) handles JIRA creation and auto-pasting
  - The web app sends report HTML (including base64-embedded screenshot images) via `window.postMessage`
  - The content script forwards the message to the background service worker, which creates the JIRA ticket via REST API
  - On JIRA, the extension extracts images from the HTML first (via DOMParser), then pastes text-only into the Visual editor, followed by pasting each image separately as a `File` item in `clipboardData.items`
  - 500ms delay between image pastes for TinyMCE processing
  - Fallback chain: paste → execCommand → textarea
  - Supports JIRA Server v7.13+ (Atlassian JEP editor); falls back gracefully if the visual editor isn't found
  - Install by [downloading the extension zip](https://github.com/zakititan/arf-bounce-report-generator/raw/refs/heads/main/extension/releases/extension.zip), unzipping, and loading the folder as an unpacked extension in `chrome://extensions` (Developer mode)
   - To repackage after changes: `npm run pack-extension`
   - Before release, run `npm run verify-extension-package`; it fails if `extension/releases/extension.zip` is missing, stale, incomplete, or contains unexpected files. This check is opt-in and is not part of `npm test`.
  - **Version check** — the web app auto-detects the extension via a ping/pong handshake (`REPORT_GENERATOR_PING` / `REPORT_GENERATOR_PONG`, deduped so duplicate PONGs can't stack banners); a sticky banner appears at the top of the page:
    - **Echo-storm immunity** — repeat PONGs for an already-handled version are ignored (no banner rebuild per echo), the bridge answers PINGs at most once per second and never replies to its own outbound message types, so a message echo loop can no longer spin the tab to 100% CPU
    - **Typed bridge errors** — invalid payloads, missing storage, and unknown message types get a `REPORT_GENERATOR_ERROR` reply (consumed by the matching pending action with an explanatory toast) instead of hanging until the button safety timeout
    - **Green banner** — extension detected and up to date (`Extension vX.X.X detected.`); auto-dismisses after 3 seconds and stays dismissed for that minimum version
    - **Yellow banner** — extension outdated, with direct download link for the latest version
    - **Red banner** - extension not installed or is outdated (pre-v4.26), with direct zip install link
    - Dismiss persists per `MIN_VERSION` in `localStorage`; reappears when min version is bumped

### Log to Sheet (Google Sheets Integration)
- **Log to Sheet button** — a "Log to Sheet" button appears in the bottom action row of ARF, Bounce, and Abuse Suspension output sections, next to the JIRA buttons; disabled until a report is generated. The Direct Unsuspend panel has its own Log to Sheet button that fetches the pasted JIRA issue's description and logs it (type: DIRECT), one row per account — a JIRA link is still required to log
- **Verified logging** — Google Apps Script URLs never return CORS headers for extension origins, so the extension detects GAS URLs and skips the CORS attempt (which always fails), going straight to an opaque `no-cors` fetch; on success it reports a verified result, on failure it surfaces the error; only allowlisted Apps Script hosts (`script.google.com`, `script.googleusercontent.com` over HTTPS) are ever fetched
- **Unverified-delivery warning** — an opaque `no-cors` write can't be confirmed, so it shows a warning toast ("open the sheet to confirm") instead of a success toast
- **View row link** — on verified success, the confirmation toast contains a clickable "View row" link straight to the appended cell (column G) in the Google Sheet
- **Google Apps Script** — writes report data to a Google Sheet via a Google Apps Script web app (`fetch()` POST); the Apps Script has the spreadsheet ID embedded and appends rows directly, returning the appended row number and a direct cell URL
- **Content-Type: application/json** — the extension sends JSON with `Content-Type` header
- **Clean output** — report type headers (e.g. `#ARF`, `#Bounce`, `#Abuse Suspension`) and screenshot filenames are stripped from the reason field before logging to the sheet
- **Column layout** — writes to columns B–G (column A is left empty): B = Date, C = ZD Ticket ID, D = JIRA Link, E = Domain/Email, F = Unsuspension Type, G = Reason
- **JIRA link from unsuspend flow** — the JIRA link in the sheet prefers the panel's currently displayed JIRA link, falling back to the request-scoped `jiraUrl:` entry in `chrome.storage.local` (keyed by report + panel + request, so concurrent reports never cross-link)
- **Sheet config** — the Apps Script URL is fetched from `/api/sheet-config` (reads `APPS_SCRIPT_URL` env var)

### Unsuspend (Abuse Desk Integration)
- **"Create TAE JIRA and Unsuspend" button** — creates JIRA → transitions to Done → adds "Unsuspended" comment → opens Abuse Desk
- **Direct Unsuspend panel** — for unsuspending without a report: just Account (single or comma-separated) + a JIRA link or an Unsuspension Reason (either suffices; a filled JIRA link must be a valid jira.directi.com URL). Unsuspend posts the custom reason when given, otherwise the JIRA link, as the Abuse Desk reason via the no-JIRA flow with the same verdict tracking/Recheck machinery; Log to Sheet still needs a JIRA link — it fetches the JIRA description through the extension and logs it as the reason (type: DIRECT, one row per account)
- **Multi-account unsuspend** — if "Other Blocked Email in Domain?" is set to Yes, the blocked accounts from the "Blocked Email Account(s)" field are also unsuspended; one JIRA is created listing all accounts, and one Abuse Desk tab is opened per account; tabs are opened by the background service worker via `chrome.tabs.create` so popup blockers can't swallow them
- **Auto-closing tabs** — Abuse Desk tabs opened by the unsuspension flow clean up after themselves: each tab reports completion to the service worker, which closes it ~3s later (10–12s on failure/unverified so toasts stay readable); manually opened Abuse Desk tabs are never touched
- **Unsuspension confirmation (status API first, badge fallback)** — after a clean Save the extension verifies from the Abuse Desk **status APIs** first, for both emails and domains: `GET /api/v1/users/status/?email=<account>&region=<region>` and, for a domain entity, `GET /api/v1/domains/status/?domain=<account>&region=<region>` (session-cookie auth, host permission already granted). **The domain endpoint carries both signals in one response** — its row includes `domain_status` *and* `customer_status` — so a domain check is a single call; asking the user endpoint with a domain instead returns 401. Both endpoints wrap their record in `data` as a **one-element array**, not an object, and the keys are `user_status` for an email and `domain_status`/`customer_status` for a domain — all three verified against live responses. A domain is only confirmed when the domain record and the customer record both read Active, matching Abuse Desk's own rule; an explicit suspension on either side is a failure, never a guess. **The response's HTTP status is deliberately ignored:** these endpoints sit behind a gunicorn proxy that stamps `401` (`Expired: 1`, `Location: .../login.html`) whenever the browser session looks stale, *while still returning the complete, valid status document in the body*. Judging the response by `response.ok` therefore threw away the only reliable reading and failed every check, including healthy ones — so usability is decided from the body alone, and a real authentication failure is caught by that body being a login page or a payload with no status key in it. Because an API read is always fresh, a positive result **short-circuits the reload entirely** — the tab closes sooner and there is no stale-render risk. Anything short of a positive API reading (unreachable, unreadable, or still reporting `Suspended` because the backend has not propagated yet) falls back to the badge.
- **Badge fallback** — the fallback needs a page reload because the AD badge does not live-update, so the content script records a per-account verify marker and reloads. The badge must then **settle**: it is trusted only once the same value appears on two consecutive reads ~800ms apart (`stableBadgeRead` polls until agreement or timeout), because the AD page renders its results table progressively and the first non-empty read can be a stale pre-save value. A badge that settles on **Suspended** gets a **5s grace window** before failing, so an eventually-consistent re-render can't produce a false negative. If the badge is unreadable the marker is re-set with `attempt: 2` and the page reloaded once more. The marker switches the post-reload load into verification mode so the automation never re-runs. Verdicts are decided in one place in `rg-lib` (`resolveVerifiedOutcome` / `resolveDomainOutcome`), and one unreadable side never voids the other. Verdicts are relayed (AD tab → service worker → report page) and aggregated per unsuspend run: the report page shows "Unsuspension verified in Abuse Desk ✓ (N/N)", a failure list, or an unverified warning. Runs with a legacy extension stay silent instead of nagging
- **In-panel action results** — every panel has a persistent results section under the report output: a **JIRA** row (ticket key linking to the issue, image-attachment counts, or a creation-failed state) on ARF/Bounce/Abuse, and an **Unsuspension** row on all five panels showing per-account verdict chips that update live (`… account` → ✓ verified / ✗ failed / ? unverified). A **Recheck** button appears inline next to the verdict chips when any accounts are failed or unverified; clicking it re-queries the current status for **only those accounts** through the same status APIs used to verify the run, and updates their chips in place — it never re-runs the unsuspension, so no Abuse Desk automation and no duplicate JIRA comment. Once everything is confirmed the button hides itself. The Clear button resets the section. The extension renders no toasts on the report page — the web app owns all notifications, so nothing overlaps
- **One-shot unsuspend reason** — the stored reason is timestamped `{reason, ts}` and only valid for 90 seconds, then ignored — stale reasons can never auto-trigger unsuspension on later manual visits to Abuse Desk pages; reasons are stored per-request plus per-account (`unsuspendReason:<requestId>:<account>`) so slow bulk tabs always find a fresh reason, and a failed verify-marker write fails closed instead of reload-looping
- **Abuse Desk automation** — the extension's content script on `abusedesk.ops.titan.email` automatically:
  1. Waits for the **Unblock** button (tolerant matching — case/whitespace-insensitive, skips disabled/hidden buttons; an already-Active account with no button reports confirmed instead of failed)
  2. Pastes the stored reason (JIRA URL for ARF/Bounce/Abuse/Direct, "Password Changed" for IP Spike) into the dialog-scoped textarea
  3. Clicks **Save reason and proceed**
  4. Polls up to ~5s for visible error elements after saving (slow networks) before reporting success (a failure toast appears instead if errors are detected)
- **Verdict causes** — unverified/failed verdict chips carry the failure cause in their tooltip (e.g. which storage keys were checked)
- **Account from URL parameter** — each Abuse Desk tab reads its account from the `?entity=` URL parameter, eliminating storage race conditions when multiple tabs open simultaneously
- **Region-aware URL** — Abuse Desk URL includes the correct `region` parameter (`us-east-1` for NA, `eu-central-1` for EU) based on MX-based region detection; region is passed through all unsuspend flows (JIRA-and-unsuspend, no-JIRA, and retry)
- **Fallback toast** — shows success/failure toast notifications at each step for user feedback

### IP Spike & Abuse Suspension Panels
- **Dedicated panels** — IP Spike and Abuse Suspension panels displayed alongside ARF and Bounce; responsive layout: 1 column (<900px), 2 columns (900–1399px), 3 columns (1400–1799px), 4 columns (≥1800px)
- **Panel order** - ARF → Bounce → IP Spike → Abuse Suspension → Direct Unsuspend → Domain Check
- **Account field** — enter the account email/domain; domain lookup auto-fills from the account input (same as ARF/Bounce)
- **Domain Lookup** — same WHOIS/Website/DKIM widget as ARF and Bounce panels
- **Partner Panel link** — "Check on Partner Panel" link opens `admin.titan.email` for manual lookups
- **Partner Panel automation** — the extension's content script on `admin.titan.email` automatically (concurrent lookups are keyed by `requestId`, so parallel Auto-checks never clobber each other):
  1. Enters the account in the search field
  2. Clicks **Get Info** (waits for the button to enable, not a fixed sleep)
  3. Clicks **View** on the Active order (word-boundary status match — `Inactive` rows are never picked)
  4. Clicks **View Account History**
  5. Reads the Action History rows and sends the raw events to the service worker, which runs the suspension/password-change analysis (shared `rg-lib` module)
  6. Returns results to the web app
- **No tab leaks** — the hidden `admin.titan.email` tab created for a lookup is closed automatically when the check finishes (or times out)
- **Login-expiry detection** — if the Partner Panel session is logged out, Auto-check returns a clear "session expired — log in" error instead of a cryptic selector failure (only triggers on the actual admin login form, never on stray password fields)
- **Stale-result guard** — lookups carry a `requestId` so a slow response from an earlier check can never be applied to a newer one
- **Password changed detection** — automatically determines if a password reset or password change occurred after the most recent suspension by comparing event positions in the Action History (newest-first ordering); matches both "Password reset" and "Password changed" actions
- **Suspension date & password changed date** — displays the most recent suspension date and last password reset date from the partner panel; shows N/A if not found
- **Auto-check button** — click to trigger the partner panel automation; results auto-fill the "Password changed after suspension?" dropdown. The check also auto-runs when the domain lookup completes, when the other-blocked mailboxes field is filled, and as a safety net on Unsuspend — for the main account and each additional blocked mailbox in parallel with per-account status rows (same plumbing as Abuse Suspension; manual click force re-checks, bare domains fall back to searching what was typed). Each IP Spike check also reads the account's **2FA flag** (`TWO_FA_ENABLED` in the Partner Panel FLAGS list, scraped on the same visit before Account History) and shows it on the same row (2FA on / 2FA missing)
- **Password changed after suspension** (IP Spike) — required dropdown field; auto-check verifies via partner panel; manual selection also supported
- **Other blocked emails** — required Yes/No ("Other Blocked Email in Domain?") with a conditional "Blocked Email Account(s) in Same Domain" field when Yes, mirroring Abuse Suspension/Bounce; blank or Yes-without-detail is rejected at unsuspend
- **Unsuspend via AD** — opens Abuse Desk tabs directly (no JIRA created), one per account including other blocked mailboxes; reason is hardcoded to "Password Changed"

#### Abuse Suspension
- **Account & Zendesk link** — required fields for the account and Zendesk ticket link
- **Other blocked emails in domain** — required Yes/No ("Other Blocked Email in Domain?") with a conditional "Blocked Email Account(s) in Same Domain" field when Yes, mirroring Bounce: the report lists them, one JIRA covers all accounts, and one Abuse Desk tab opens per account on unsuspend
- **Domain auto-fill** — typing or pasting in the Account field auto-populates the Domain Lookup input and triggers lookup (same as ARF/Bounce)
- **Domain Lookup** — same WHOIS/Website/DKIM widget as ARF and Bounce panels; website and DKIM are informational only (not validated)
- **Laravel .env check** — automatically probes `/.env`, `/.env.backup`, `/.env.old`, `/api/.env` for exposed Laravel config files containing SMTP credentials; results shown as coloured badges (⚠ Exposed / ✓ Not Found) with skeleton shimmer while checking
- **XML-RPC check** — automatically probes `/xmlrpc.php` with an XML-RPC `system.listMethods` call to detect publicly accessible WordPress XML-RPC endpoints; results shown as coloured badges (⚠ Accessible / ✓ Not Found) with skeleton shimmer while checking
- **WordPress detection** — automatically probes for WordPress signatures (`wp-content`/`wp-includes` in page source, `/wp-login.php` login form, WP REST API at `/wp-json/wp/v2/users`); results shown as coloured badges (⚠ Detected / ✓ Not Found) with skeleton shimmer while checking; always appears in report as `Hosted on WordPress: Yes / No / Not Checked`
- **Password changed after suspension** (Abuse Suspension) — required dropdown field (**must be Yes** to generate — blank or No blocks the report); the Partner Panel check now auto-runs with the domain lookup, when the other-blocked mailboxes field is filled, and as a safety net on Generate — for the main account **and** each additional blocked mailbox in parallel (one Partner Panel tab per mailbox, like unsuspension): the dropdown, dates, and auto-selected "Password changed" assurance reflect the main account, while every mailbox gets a compact status row (dot + word: Password changed with reset date / Not changed / Check failed / Checking…) in the results card. The Auto-check button force re-checks; bare-domain accounts are skipped (the check needs a mailbox)
- **Assurances** (required) — single-group assurance buttons: Virus scan shared, Fixed SMTP issues, + Other (custom text); "Password changed" is auto-selected based on partner panel check (not a manual button)
- **Screenshot upload** — drag-and-drop or file picker for virus scan evidence images; renders inline in the output
- **Generate report** — produces a structured text report with domain age, DKIM status ("Set" or "Not Set" only), Laravel SMTP compromise status, XML-RPC vulnerability status, WordPress detection, and selected assurances
- **JIRA** — creates TAE JIRA with title "Abuse unsuspension request" and `Abuse_unsuspension` label
- **Unsuspend** — creates JIRA → transitions to Done → opens Abuse Desk (uses ZD link as reason)
- **Log to Sheet** — logs the report to the tracking Google Sheet (type: ABUSE)
- **Sticky generate + clear** — generate button sticks to the bottom of the panel; Clear button sits below it (same as ARF/Bounce)

### Direct Unsuspend Panel
- **No report needed** — four fields only: Account (single or comma-separated), optional JIRA link, optional Unsuspension Reason (either suffices to unsuspend; both blank is rejected), and Suspension type (Bounce/ARF); no stepper or output section
- **Unsuspend via AD** — posts the Unsuspension Reason when filled, otherwise the JIRA link as the Abuse Desk unblock reason through the no-JIRA extension flow (empty report text/HTML); without a JIRA link there is no account auto-fill or Done-marking. Per-account verdict chips + Recheck work exactly like the other panels
- **JIRA Done + comment on completion** — when a run completes, the pasted issue is transitioned to Done (discovered transition, fallback `71`) with an `Unsuspended <accounts>` comment, via the extension's session auth; unconditional by design (any verdicts), failures warn without touching verdicts
- **Account auto-fill from JIRA** — entering a valid JIRA link auto-fills the Account field (always overwrites) with every email/domain found anywhere in the issue summary (validated, deduped); sniffs a suspension-type prefix for the dropdown when present
- **Region chip** — MX-based region detection runs on account blur (first account wins for multi-account runs)
- **Domain Lookup** — same WHOIS/Website/DKIM widget as Bounce; auto-fills from the first account and looks up as you type, with its own Lookup button and collapsible result card
- **Log from JIRA** — "Log to Sheet" fetches the issue description via the extension (`GET /rest/api/2/issue/{key}?fields=description`, session-cookie auth, key parsed from the pasted link — browse path or `selectedIssue` param), strips report markers, truncates to 45k chars (Sheets cell limit), and logs one row per account with the selected suspension type (BOUNCE/ARF) in the Unsuspension Type column. With no JIRA link (reason-only unsuspend) this button warns and does nothing
- **Draft persistence** — inputs survive refresh like the other panels; included in Clear-all

### Domain Check Panel
- **Read-only diagnostics** — a sixth tab, one field in (domain *or* email) and one report out. Nothing is unsuspended, no JIRA is filed, and no state is changed: the panel has no Create JIRA, Unsuspend, or Log to Sheet control, and a wiring test asserts those controls stay out of the markup
- **Ten checks, all independent** — Abuse Desk status, WHOIS, Website, MX, SPF, DMARC, DKIM, Laravel `.env`, XML-RPC, and WordPress. Each renders its own row as soon as it resolves, so one slow or failing check never blocks the others (`Promise.allSettled`)
- **Every Abuse Desk reading is its own field** — *Domain Status*, *Customer Status*, and (for an email) *Email Status* each get a separate row and badge, so a suspended customer is visible on its own rather than hidden inside a combined "Domain active · Customer active" string. The order puts what was actually asked about first: an email's own mailbox status leads, a domain's own record leads otherwise. The badge carries the classification; the detail shows the raw value the API returned, so an unusual value like `inactive` is still visible verbatim
- **Abuse Desk is the only authority on suspension** — the other checks report their own findings and feed an "issues found" count, but they never flip the suspended verdict. A parked website is a fact about the site, not proof the domain is suspended. An unreadable Abuse Desk response reports *unknown*, never *active*. The overall verdict comes from the extension's own `outcome`, so the panel always agrees with what the unsuspension flow would decide
- **The status APIs need the extension** — they are only reachable from the extension (host permission + session cookie), so that one row goes over a new `REPORT_GENERATOR_DOMAIN_STATUS` bridge; the other nine are ordinary web-app API calls. Without the extension installed, that row reads "unknown" and the rest still work
- **Region is detected first** — MX-based region detection (NA/EU) runs before the Abuse Desk call, because the status API requires `&region=`. The app's internal `na`/`eu` token is converted to the API's real `us-east-1`/`eu-central-1`: passing the token through makes the API answer with a valid but **empty** body (`{"data": []}`), which reads as a bare "Unknown" with nothing to act on
- **An empty result names itself** — when Abuse Desk has no record for the account in that region, the row says so explicitly ("No Abuse Desk record for … in region …") instead of an unexplained "Unknown"
- **One call per entity** — a domain reads `domain_status` + `customer_status` from `/domains/status`; an email reads `user_status` from `/users/status`, which also carries the domain's own status, so a single request answers both
- **New `/api/mail-records` endpoint** — MX records, SPF, and DMARC in one cached, rate-limited call (Google DNS-over-HTTPS, as the DKIM check already does). SPF lives on the apex domain, DMARC on `_dmarc.<domain>`
- **Detail text is inserted as text, never as HTML**, so a hostile API string cannot inject markup into the report

### Mailboards Integration
- **Check on Mailboards** — a "Check on Mailboards" link sits below the Account field in both ARF and Bounce panels, linking to [mailboards.ops.titan.email](https://mailboards.ops.titan.email)
- **Smart parameter selection** — if the Account field contains an email address (`@` present), the URL uses `?email=`; otherwise it uses `?domain=`; falls back to bare `?env=prod` when the Account field is empty
- **Dynamic href updates** — the link URL updates in real-time as the Account field is typed or pasted into; no report generation required
- **MX-based region detection** — automatically detects account region (NA/EU) via DNS MX lookup; EU accounts use `env=euprod` instead of `env=prod`

### Abuse Desk Quick Link
- **Check ARF count** — a "Check on AD" button sits in a 50/50 split row alongside the ARF Complaints field, linking to the Abuse Desk history page (`abusedesk.ops.titan.email/history.html`) with the Account name as the `entity` parameter
- **Dynamic href** — the link URL updates in real-time as the Account field is typed or pasted into
- **MX-based region detection** — EU accounts (MX `mx0101.titan.email`) use `region=eu-central-1`; NA accounts (MX `mx1.titan.email`) use `region=us-east-1`

### User Agent Quick Link (Bounce Panel)
- **Check User Agent** — a "Check User Agent" button sits below "Check on Mailboards" in the Bounce panel, linking to [mailboards.ops.titan.email/mail_analytics](https://mailboards.ops.titan.email/mail_analytics) with `sender` set to the Account value and `from_date`/`to_date` extracted from the 1st column of the uploaded CSV
- **Date extraction** — `from_date` is taken from the last data row's 1st column; `to_date` is taken from the first data row's 1st column; timestamps are truncated to `YYYY-MM-DD`
- **Dynamic href** — the link URL updates when the Account field changes or a CSV is uploaded/cleared
- **MX-based region detection** — EU accounts use `env=euprod` instead of `env=prod`

### MX Region Detection (NA/EU)
- **Automatic region detection** — when a domain lookup is triggered, an MX record query runs in parallel via Google DNS-over-HTTPS
- **MX-to-region mapping** — `mx1.titan.email` → NA (default); `mx0101.titan.email` → EU
- **Dynamic link updates** — AD link uses `region=eu-central-1` for EU; Mailboards and User Agent links use `env=euprod` for EU
- **Graceful fallback** — defaults to NA (`region=us-east-1`, `env=prod`) if MX lookup fails or returns an unknown MX record
- **Custom event architecture** — region detection dispatches a `regionchange` event on the account input to re-trigger link updaters without causing infinite loops

### Testing
- **838 unit tests across 33 files** - covers `sanitiseDomain` (39 edge cases), `checkRateLimit`/`classifyFetchError`/token helpers, website-check helpers, `withMiddleware` CORS/rate-limit middleware, `safeEqual` (10 cases), `createCache` (8 cases including TTL expiry and pruning), `getClientIp` (6 cases), `rateLimitInMemory` (6 cases), pure functions `escapeHtml`/`parseCsvRow`/`sanitiseDomainInput`/`sanitiseAccountInput`/`describeReason`/`parseAgeToDays` plus pending-request TTL eviction, screenshot cap arithmetic, and typed extension-error validation, website-check-helpers (10 cases), RDAP response parsing (12 cases), DKIM lookup and config (18 cases), API fetch wrappers (15 cases), MX region detection (11 cases), extension `rg-lib` (~100 assertions), background timeout/unsuspend flows, auth redirects, extension-package verification, bridge messaging, Abuse Desk helpers, and Partner Panel helpers
- **rg-lib.test.js** — unit tests for the extension's shared logic module: `analyzeHistory` (suspension/password-change matching incl. "Unsuspended" exclusion and case-insensitivity), `buildJiraIssueBody` (project/type/priority IDs, per-panel labels, conditional Zendesk field), `extractImagesRegex` (base64 extraction, alt-derived filenames, fallbacks), `buildFallbackJiraUrl` (param correctness + 2000-char description truncation), `isReasonFresh` (90s TTL boundary conditions), plus `capInlineImages` (count/per-image/total caps), `matchesActiveStatus` (word-boundary, rejects `inactive`), `createPendingMap` (request-keyed async slots), `discoverDoneTransitionId` (Done-over-Closed preference), `isValidJiraCreatePayload`, `buildBulkSummary` (dedupe), per-account reason keys, Apps Script URL allowlisting, storage janitor (`findStaleStorageKeys`), the fallback-HTML size gate, JIRA issue-key extraction (`extractJiraIssueKey`) and description message validation
- **Config integrity checks** — all keyword/pattern arrays are verified at test time for empty strings and lowercase consistency
- **Pure function extraction** — `escapeHtml`, `parseCsvRow`, `sanitiseDomainInput`, `sanitiseAccountInput` extracted to `scripts/pure.js` for testability; `app.js` re-exports from there; the extension equivalent lives in `extension/rg-lib.js`

### Security
- **Login gate** — password-protected access via `login.html` + Vercel Edge middleware with HMAC-SHA256 signed cookies
- **No default password** — `APP_PASSWORD` environment variable must be set; no fallback `'changeme'` default; trailing whitespace is trimmed automatically
- **Constant-time password comparison** — login handler uses an XOR loop (`safeEqual()`) to prevent timing attacks
- **Login rate limiting** — the `/api/login` endpoint uses the shared rate-limit store to prevent brute-force attacks
- **CORS** — all API endpoints restrict `Origin` to `APP_ORIGIN` env var; `Vary: Origin` header is set correctly; no wildcard fallback when `APP_ORIGIN` is empty
- **Rate limiting** — max 20 requests/min per IP on all API endpoints; in-memory per-instance store with auto-pruning above 10,000 entries
- **Session token expiry** — auth cookies carry an 8-hour expiry enforced during signature verification; leaked tokens are automatically rejected after 8 hours
- **Hardened auth cookie** — `__Host-` cookie prefix enforces `Path=/` + `Secure` at the browser level, preventing subdomain cookie overwrite
- **Rate-limit spoofing prevention** — IP is taken from the first entry in `X-Forwarded-For` (set by Vercel's trusted edge); falls back to `req.socket.remoteAddress`
- **Hostname validation** — domain input regex rejects IPv4/IPv6 addresses, localhost variants, `.localhost`/`.local`/`.internal` TLDs, consecutive dots, and hyphen-leading labels; `@` stripping prevents email-based bypass
- **CSP hardening** — Content-Security-Policy includes `base-uri 'self'`, `form-action 'none'`, and `object-src 'none'` to prevent injection via `<base>`, form-jacking, and plugin attacks
- **HSTS** — `Strict-Transport-Security` header enforces HTTPS with `max-age=31536000; includeSubDomains; preload`
- **Middleware URL matching** — public path check uses exact match or subpath prefix (`pathname === p || pathname.startsWith(p + '/')`) to prevent `/api/login-staging` from bypassing auth
- **XSS prevention** — API response values (verdict, DKIM selectors) and validation error labels are set via `textContent` instead of `innerHTML` to prevent HTML injection
- **Safe login redirect** — middleware retains only internal paths (including query strings), and login rejects external/open redirects before navigating after authentication
- **API error resilience** — all fetch calls are wrapped in a centralized `apiFetch()` helper that safely handles network errors and non-JSON responses instead of crashing
- **Extension host permissions** — Chrome extension declares `host_permissions` for `https://jira.directi.com/*`, `https://admin.titan.email/*`, and `https://api-abusedesk.ops.titan.email/*` to enable authenticated REST API calls, Partner Panel automation, and Abuse Desk USER STATUS verification using browser session cookies; sheet logging detects Google Apps Script URLs and goes straight to `no-cors` (CORS always fails against GAS); content-script injection is limited to the production deployment domain
- **Extension bridge hardening** — all `window.postMessage` relays target the validated sender origin (never `'*'`, except the initial PONG beacon); inbound payloads are shape-validated before forwarding, and the bridge never replies to its own outbound message types
- **Typed extension errors** — the bridge answers invalid payloads, missing storage, and unknown types with a `REPORT_GENERATOR_ERROR` code the web app routes to the matching pending action (button reset + explanatory toast) instead of hanging to the safety timeout
- **Session expiry handling** — the frontend API wrapper redirects to the login page on any HTTP 401, so an expired 8-hour session never leaves users staring at failed lookups

### Code Quality & Performance
- **No theme flash** — inline `<script>` in `<head>` sets dark theme before first paint, preventing flash on dark-mode systems
- **Regex constants** — frequently used regexes (`LOCAL_TLD_RE`, `HTML_TAG_RE`, `WHITESPACE_RE`) are module-level constants, not recreated per call
- **Drag event caching** — `getElementById` results are cached in a `Map` instead of queried on every ~60Hz drag event
- **Shared utilities** — `safeEqual()`, `getClientIp()`, `escapeHtml()` extracted into reusable helpers; `renderReportOutput()` and `clearPanel()` deduplicate generate/clear logic across ARF and Bounce
- **Button CSS consolidation** — `.btn-tool-link` base class shared by Mailboards, User Agent, and Abuse Desk buttons; unique overrides kept minimal
- **Toast timer safety** — rapid `showToast()` calls clear the previous timer, preventing premature hide
- **Memory leak prevention** — screenshot data URLs are explicitly nulled before array clear to free base64 strings; unanswered extension requests are evicted after a 90s TTL (they retain button references); in-flight screenshot reads count toward the 10-image cap so rapid pastes can't bypass it, and single files over 20MB are skipped; the per-report JIRA map is capped at 50 entries
- **Storage quota protection (extension)** — manual-fallback report HTML is capped at 500KB in `chrome.storage.local`, and a startup janitor removes expired unsuspend/verify/fallback/JIRA keys so a long-lived profile can't grow toward the quota
- **Null guard coverage** — `toggleOtherBlockedField`, `toggleAssurance`, `toggleContactFormAssurance` all guard against missing DOM elements
- **Backend API caching** — generic `createCache(ttlMs)` utility with 15-minute TTL applied to WHOIS, Website Check, and DKIM Check endpoints; auto-prunes stale entries above 1000 entries
- **DKIM early termination** — queries 2 base selectors first (`titan`, `neo`); skips 18 indexed selectors if match found, reducing DNS queries by ~89% for common cases
- **`sanitiseDomain` memoization** — caches last 200 results to avoid redundant regex-heavy validation on repeated calls
- **`parseAgeToDays` extraction** — age parsing extracted from inline DOM logic into a pure function for direct unit testing (6 accumulation cases)
- **Pure function extraction** — `escapeHtml`, `parseCsvRow`, `sanitiseDomainInput` moved to `scripts/pure.js` (no DOM dependencies) so they can be imported and tested in Node.js
- **X-XSS-Protection header removed** — modern browsers ignore this header; it was never effective against DOM-based XSS
- **RDAP-first WHOIS** — domain lookups use the free IANA RDAP protocol (no API key, structured JSON) with WhoisJSON as fallback; supports 200+ TLDs via hardcoded map + IANA bootstrap for unmapped TLDs
- **Account field sanitisation** — `sanitiseAccountInput()` strips HTML tags, `javascript:` protocol, and control characters from pasted domain values while preserving email addresses (detected by `@`) for use with Mailboards and Abuse Desk links
- **Login error text reset** — `errorText.textContent` is cleared on page load to prevent stale error messages from persisting across refreshes
- **CSS optimization** — consolidated duplicate selectors, moved shared properties to base rules
- **Zero production dependencies** — removed Vercel KV; in-memory rate limiting only; `APP_ORIGIN` read at request time for CORS flexibility
- **DRY IP extraction** — `withMiddleware` delegates to `getClientIp()` instead of duplicating IP extraction logic
- **DNS trailing dot handling** — MX/DNS lookups strip the FQDN trailing dot (`mx0101.titan.email.` → `mx0101.titan.email`) before comparison

---

## Project Structure

```
├── index.html                      # Main app UI (ARF, Bounce, IP Spike, Abuse Suspension, Direct Unsuspend, and Domain Check panels)
├── login.html                      # Password login page
├── favicon.svg                     # App favicon
├── middleware.js                   # Vercel Edge middleware (auth gate + HMAC cookie verification)
├── vercel.json                     # Vercel config (clean URLs, security headers)
├── package.json                    # Node deps (used for local dev / tests)
├── .gitignore
├── api/
│   ├── _utils.js                   # Shared helpers: sanitiseDomain, createCache(ttlMs), checkRateLimit (in-memory Map), signToken, verifyToken, safeEqual, getClientIp, CORS headers, classifyFetchError
│   ├── config.js                   # Centralised API config (rate limits, DKIM selectors, website-check patterns, parked keywords, RDAP TLD map with 200+ entries)
│   ├── whois.js                    # WHOIS lookup serverless function (RDAP-first with WhoisJSON fallback, cached 15 min)
│   ├── website-check.js            # Website reachability & classification (SPA detection, parked/placeholder detection, redirect analysis; cached 15 min)
│   ├── dkim-check.js               # DNS DKIM selector check (cached 15 min, early termination)
│   ├── mail-records.js             # Mail infrastructure check — MX records, SPF (apex), DMARC (_dmarc) via DNS-over-HTTPS (cached 15 min)
│   ├── laravel-check.js            # Laravel .env exposure check — probes for exposed SMTP credentials (cached 15 min)
│   ├── xmlrpc-check.js             # XML-RPC SMTP vulnerability check — probes /xmlrpc.php for accessible endpoints (cached 15 min)
│   ├── wordpress-check.js          # WordPress detection — probes for wp-content, wp-login.php, WP REST API (cached 15 min)
│   ├── health.js                   # Health-check endpoint (probes WhoisJSON + Google DNS)
│   ├── login.js                    # Login handler — constant-time password check, rate limited, sets signed auth cookie
│   └── sheet-config.js             # Returns Google Sheet ID and Apps Script URL from env vars for Log to Sheet feature
├── scripts/
  │   ├── app.js                      # Core app logic (ARF, Bounce, Abuse Suspension generate; IP Spike/Direct unsuspend; domain lookup; CSV; unified state; event delegation)
 │   ├── pure.js                     # Pure functions (escapeHtml, parseCsvRow, sanitiseDomainInput, sanitiseAccountInput, pending-request TTL eviction, screenshot cap arithmetic) — no DOM dependencies
 │   ├── api.js                      # Frontend API helpers (fetchWhois, fetchWebsiteCheck, fetchDkimCheck, lookupMx, fetchLaravelCheck, fetchXmlrpcCheck, fetchWordPressCheck — throws on non-2xx)
 │   ├── auth.js                     # Safe login-redirect helpers (internal-path only)
 │   ├── report-actions.js           # Report action payload shaping (unsuspend account lists, sheet report types/reason cleaning)
│   └── ui.js                       # UI helpers (showToast with types, theme toggle with transition, stepper, age colors, validation display, drag-and-drop)
├── styles/
│   └── main.css                    # All styles (light/dark theme tokens, layout, stepper, skeleton shimmer, toast types, extension modal, responsive)
├── extension/                      # Chrome extension (Manifest V3) for JIRA integration, Abuse Desk automation, and Google Sheets logging
  │   ├── manifest.json               # Extension config: v4.26, permissions, ES-module service worker, content scripts for webapp, JIRA, Abuse Desk, and Partner Panel
 │   ├── rg-lib.js                   # Shared pure logic (ESM): history analysis, JIRA body builder, image extraction + caps, fallback URL builder, reason-TTL check, per-account reason keys, transition discovery, pending-map, storage janitor — imported by the service worker and unit-tested
 │   ├── background.js               # Module service worker: create-jira with payload validation (+optional markDone with discovered transition), log-to-sheet with verified response and URL allowlist, keyed partner-panel-lookup (closes its tab, analyzes raw events), open-abusedesk-tabs, startup storage janitor
 │   ├── webapp-helpers.js           # Classic-script pure helpers for the webapp bridge: origin rules, reply routing, message validation, error replies, outbound-type guard, PONG throttle
 │   ├── ad-helpers.js               # Classic-script pure helpers for Abuse Desk: tolerant button matching, per-account reason keys, freshness selection, error polling constants
 │   ├── partner-helpers.js          # Classic-script pure helpers for Partner Panel: Active word-boundary match, data-URL parsing, login-form detection
  │   ├── content-webapp.js           # Content script on Report Generator: handles JIRA creation, JIRA description fetch, Unsuspend (create + markDone + AD via background), partner panel lookup, sheet logging with cellUrl result; always replies (typed errors), targeted origins, PONG throttling
 │   ├── content-jira.js             # Content script on JIRA: fallback paste strategy (text first, images one by one); reads scoped-then-plain report keys, skips malformed images
 │   ├── content-abusedesk.js        # Content script on Abuse Desk: freshness-checked per-account reason (90s TTL), tolerant automation, polled error watch, reload verification with fail-closed marker writes, auto-close report
 │   ├── content-partner-panel.js    # Content script on admin.titan.email: automates account lookup, order view, account history scraping; condition-based waits; login-expiry detection; sends raw events
│   ├── releases/extension.zip      # Packaged extension for easy distribution
│   └── icons/                      # Extension icons (16/48/128px)
└── tests/
    ├── sanitiseDomain.test.js      # Unit tests for domain sanitisation logic (39 cases)
    ├── api-handlers.test.js        # Tests for checkRateLimit, classifyFetchError, signToken/verifyToken
    ├── website-check.test.js       # Tests for website classification helpers + config integrity
    ├── withMiddleware.test.js       # Tests for CORS, rate limiting, and method guard middleware
    ├── safeEqual.test.js           # Tests for constant-time string comparison (10 cases)
    ├── createCache.test.js         # Tests for generic TTL cache utility (8 cases)
    ├── getClientIp.test.js         # Tests for IP extraction from X-Forwarded-For (6 cases)
    ├── rateLimitInMemory.test.js   # Tests for in-memory rate limiter (6 cases)
    ├── pureFunctions.test.js       # Tests for pure functions: escapeHtml, parseCsvRow, sanitiseDomainInput, sanitiseAccountInput, describeReason, parseAgeToDays, pending-request eviction, screenshot caps, extension-error validation
    ├── website-check-helpers.test.js # Tests for website-check exported helpers (extractMetaRobots, hasNoindex, isImageOnlyPage, isSpaShell)
    ├── whois-rdap.test.js          # Tests for RDAP response parsing and TLD map coverage (12 cases)
    ├── dkim-check.test.js          # Tests for DKIM DNS lookup and config constants (18 cases)
    ├── api-fetch.test.js           # Tests for frontend API fetch wrappers and client-side cache (15 cases)
    ├── lookupMx.test.js            # Tests for MX-based region detection (11 cases)
    ├── rg-lib.test.js              # Tests for extension shared logic: history analysis, JIRA body, image extraction + caps, fallback URL, reason TTL, transition discovery, pending-map, storage janitor (~100 assertions)
    ├── background-timeout.test.js  # Tests for the fetch timeout fallback (AbortController when AbortSignal.timeout is unavailable)
    ├── background-unsuspend.test.js # Tests for request-scoped unsuspend-reason persistence ordering and failure handling
    ├── auth-redirect.test.js        # Tests for safe login-redirect preservation and fallback
    ├── extension-package.test.js    # Tests comparing the packaged extension zip against extension source
    ├── extension-messaging.test.js  # Tests for bridge helpers: origins, reply routing, message validation, error replies, echo immunity, PONG throttle
    ├── ad-helpers.test.js           # Tests for Abuse Desk helpers: button matching, reason keys, freshness, error polling
    └── partner-helpers.test.js      # Tests for Partner Panel helpers: status matching, data-URL parsing, login detection
```

---

## API Endpoints

| Endpoint | Method | Description |
|---|---|---|
| `/api/whois?domain=` | GET | Returns domain creation date, age, and `source` (`rdap` or `whoisjson`) |
| `/api/website-check?domain=` | GET | Returns `verdict`: Valid Website / No website + `reason` |
| `/api/dkim-check?domain=` | GET | Returns DKIM `status` and `selectors_found` array |
| `/api/laravel-check?domain=` | GET | Returns `vulnerable` (boolean) and `reason` for Laravel .env exposure |
| `/api/xmlrpc-check?domain=` | GET | Returns `vulnerable` (boolean) and `reason` for XML-RPC accessibility |
| `/api/wordpress-check?domain=` | GET | Returns `detected` (boolean) and `reason` for WordPress detection |
| `/api/login` | POST | Validates password and sets HMAC-signed auth cookie |
| `/api/health` | GET | Health-check — probes WhoisJSON and Google DNS, returns `{ status: "ok"|"degraded" }` |
| `/api/sheet-config` | GET | Returns `{ sheetId, appsScriptUrl }` from `GOOGLE_SHEET_ID` and `APPS_SCRIPT_URL` env vars |

All API endpoints enforce:
- **CORS** — `Origin` must match `APP_ORIGIN` env var (read at request time); `Vary: Origin` is set
- **Rate limiting** — max 20 requests/min per IP; in-memory per-instance store with auto-pruning above 10,000 entries

---

## Environment Variables

Set these in the **Vercel Dashboard → Settings → Environment Variables**:

| Variable | Required | Description |
|---|---|---|
| `APP_PASSWORD` | ✅ | Password used to access the tool via `login.html` |
| `AUTH_SECRET` | ✅ | Random secret used to HMAC-sign the auth session cookie |
| `WHOISJSON_API_KEY` | ⭐ | API key for [whoisjson.com](https://whoisjson.com) WHOIS lookups (optional — used as fallback when RDAP fails) |
| `APP_ORIGIN` | ✅ | Your deployment URL (e.g. `https://your-app.vercel.app`) — used for CORS |
| `APPS_SCRIPT_URL` | ⭐ | Google Apps Script web app URL for Log to Sheet feature (optional — the Apps Script has the spreadsheet ID embedded) |

> **Generating `AUTH_SECRET`:** Run `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` or use [generate-secret.vercel.app](https://generate-secret.vercel.app/32).

> **After adding or changing env vars**, trigger a manual redeploy in Vercel for them to take effect.

---

## Deployment

This project is deployed on **Vercel** with no build step — it's served as static HTML with serverless API functions.

### Deploy your own

1. Fork or clone this repo
2. Import into [Vercel](https://vercel.com)
3. Set all four required **Environment Variables** listed above
4. Enable **Vercel Analytics** in your project's Analytics tab
5. Deploy — no build command or output directory needed

---

## Local Development

The API functions require the Vercel CLI to run locally:

```bash
npm i -g vercel
vercel dev
```

Then open [http://localhost:3000](http://localhost:3000).

Create a `.env.local` file in the project root:

```
APP_PASSWORD=yourpassword
AUTH_SECRET=your-random-hex-secret
APP_ORIGIN=http://localhost:3000
WHOISJSON_API_KEY=your-api-key  # optional — RDAP is primary; WhoisJSON is fallback
APPS_SCRIPT_URL=https://script.google.com/macros/s/.../exec  # optional — for Log to Sheet
```

> **Note:** Domain lookup, website check, and DKIM check will not work if you open `index.html` directly in a browser — they require the serverless API functions to be running via `vercel dev`.

---

## Usage

### ARF Report
1. Fill in complaint details
2. Upload screenshot(s) of the email content (max 10, 20MB each — the cap holds even under rapid repeat pastes) via drag-and-drop or file picker
3. Enter the sender domain and click **Lookup** to auto-fill WHOIS, website, and DKIM fields
   - You can paste a full email address — the local-part is stripped automatically
   - The progress stepper (1 → 2 → 3) tracks WHOIS, Website, and DKIM completion
   - Domain age is colour-coded (red <30d, amber 30–180d, green 180d+)
4. Select active assurances (organised into Email Hygiene and Technical subgroups)
5. Click **Generate ARF Report** (or press `Ctrl`/`Cmd` + `Enter`) → screenshots appear inline
6. Click **Copy** to copy the full report to clipboard
7. Enter a Zendesk ticket link in the "Zendesk Ticket Link" field (required)
8. Click **Create TAE JIRA** → JIRA ticket is created via REST API
9. Or click **Create TAE JIRA and Unsuspend** → JIRA created + marked Done + "Unsuspended" comment + Abuse Desk opens
10. Click **Log to Sheet** to append the report to the tracking Google Sheet (uses the JIRA created in step 8 or 9)

### Bounce Report
1. Select previous unblock status
2. Upload the bounce list CSV (header row is automatically excluded from the count)
   - Domain is auto-detected from the 2nd or 3rd CSV column and Lookup runs immediately
   - A `< 40` / `>= 40` badge shows the row count threshold
3. Fill in remaining domain details (website and DKIM are auto-populated from the lookup)
4. If "Other Blocked Email in Domain?" is Yes, enter comma-separated blocked accounts in the "Blocked Email Account(s)" field (these will also be unsuspended)
5. Select active assurances
6. Click **Generate Bounce Report** (or press `Ctrl`/`Cmd` + `Enter`) → copy the output
7. Enter a Zendesk ticket link in the "Zendesk Ticket Link" field (required)
8. Click **Create TAE JIRA** → JIRA ticket is created via REST API
9. Or click **Create TAE JIRA and Unsuspend** → JIRA created (listing all accounts) + marked Done + Abuse Desk opens one tab per account
10. Click **Log to Sheet** to append the report to the tracking Google Sheet (uses the JIRA created in step 8 or 9)

### IP Spike Unsuspend
1. Enter the account email/domain in the Account field
2. Domain lookup auto-runs (same as ARF/Bounce)
3. The password check auto-runs with the domain lookup (or click **Auto-check** to force it) — the extension opens `admin.titan.email`, searches the account, views the active order, and reads the Account History
4. The "Password changed after suspension?" dropdown auto-fills based on the history analysis
5. Suspension Date and Last Password Changed dates appear in a results card below the dropdown
6. If other emails are blocked in the same domain, select Yes and list them — password checks run for them too, and unsuspend opens one Abuse Desk tab per account
7. Click **Unsuspend via AD** — opens Abuse Desk tabs directly with reason "Password Changed" (no JIRA created)

### Abuse Suspension
1. Enter the account email/domain in the Account field — domain auto-fills and lookup runs automatically
2. Enter the Zendesk ticket link (required)
3. Review domain lookup results (website and DKIM are informational, not validated)
4. Laravel .env, XML-RPC, and WordPress checks run automatically alongside website/DKIM — results shown as coloured badges
5. Password change auto-checks via partner panel when the lookup runs or the other-blocked mailboxes are filled (main account + any other blocked mailboxes in parallel; per-mailbox status rows appear below the dropdown; "Password changed" assurance auto-selects if the main account is confirmed) — click **Auto-check** to force a re-check
6. Select additional assurances: Virus scan shared and/or Fixed SMTP issues (at least one required)
7. Upload virus scan evidence screenshots (optional)
8. Click **Generate Abuse Suspension Report** → report with domain age, DKIM, Laravel SMTP compromise, XML-RPC vulnerability, WordPress detection, and assurances appears
9. Click **Create TAE JIRA** → JIRA ticket created with title "Abuse unsuspension request"
10. Or click **Create TAE JIRA and Unsuspend** → JIRA created + marked Done + Abuse Desk opens
11. Click **Log to Sheet** to append the report to the tracking Google Sheet

---

## Security

- **Auth cookie** is HMAC-SHA256 signed using `AUTH_SECRET` — forgery without the secret is not feasible
- **Session token expiry** — auth tokens carry a `sub` and `iat` claim; verified tokens expire after 8 hours
- **`__Host-` cookie prefix** — prevents subdomain cookie overwrite; also enforces `Path=/` and `Secure` at the browser level
- **Edge middleware** re-verifies the cookie signature on every request using Web Crypto API
- **`api/login.js`** uses Node.js `crypto.createHmac` (Node runtime); **`middleware.js`** uses `crypto.subtle` (Edge runtime) — both produce identical signatures with identical claim validation
- **Constant-time comparison** in `api/login.js` prevents timing-based password inference
- **Login rate limiting** prevents brute-force password guessing
- **IP extraction** — uses the first entry in `X-Forwarded-For` (set by Vercel's trusted edge proxy); falls back to `req.socket.remoteAddress`
- **No default password** — `APP_PASSWORD` must be set as an environment variable; the server returns a 500 error if it's missing
- **CORS** prevents API calls from unauthorised origins; `Vary: Origin` is set to avoid cache poisoning
- **Rate limiting** mitigates brute-force and scraping; in-memory per-instance store with auto-pruning to prevent memory leaks
- **CSP** includes `base-uri 'self'`, `form-action 'none'`, and `object-src 'none'` directives
- **HSTS** enforces HTTPS with `max-age=31536000; includeSubDomains; preload`
- **Middleware URL matching** uses exact path or subpath prefix to prevent `/api/login-staging` from bypassing auth
- **`AUTH_SECRET`** and **`APP_PASSWORD`** are never committed to the repo — always set via environment variables
- **Hostname validation** rejects IPv4/IPv6 addresses, localhost names, `.localhost`/`.local`/`.internal` TLDs (SSRF prevention), consecutive dots, hyphen-leading labels, and email local-parts
- **Extension host permissions** — declares `host_permissions` for `https://jira.directi.com/*`, `https://admin.titan.email/*`, and `https://api-abusedesk.ops.titan.email/*` to enable authenticated REST API calls, Partner Panel automation, and Abuse Desk status verification using browser session cookies
- **Content-script injection scope** — the webapp content script matches the production domain, Vercel preview deployments, and `localhost:3000` (for `vercel dev`) so the version check works everywhere the tool actually runs
- **One-shot unsuspend reason** — the Abuse Desk automation reason is timestamped and expires after 90 seconds, preventing stale stored state from triggering unintended unsuspensions on manual page visits
- **Session expiry handling** — frontend API calls redirect to `login.html` on HTTP 401

---

## Tech Stack

- **Frontend:** Vanilla HTML, CSS, JavaScript (no frameworks, no build step)
- **Backend:** Vercel Serverless Functions (Node.js 18+)
- **Auth:** Vercel Edge Middleware with HMAC-SHA256 signed session cookie
- **Fonts:** Inter + DM Mono via Google Fonts
- **Hosting:** Vercel
- **Analytics:** Vercel Analytics + Speed Insights
