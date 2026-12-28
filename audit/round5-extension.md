# Thread Round 5 Extension Audit

Scope: HEAD `7aba1b9` on branch `freebuff/53da34a7453332e17f8f4e82`. This is a fresh, read-only audit of the Chrome extension and its pages: `apps/extension/*`, `apps/web/projects.*`, `manifest.json`, and `eval/extension.mjs`. I did not edit product or test files. The only repository file written is this report. Node is v24.22.1 and npm is 11.19.1. No Chromium or Chrome binary is installed. I did not run `npm test`, release packaging, or anything that writes `dist/`.

## Checks and probes run

| Check | Observed result |
| --- | --- |
| `node eval/extension.mjs` | Exit 0; `extension checks passed`. |
| `node eval/keyboard.mjs` | Exit 0; `keyboard check passed; groups= 1`. |
| `node scripts/check.mjs` | Exit 0; 53 modules, 120 local imports, 11 HTML assets, 4 JSON files, 7 manifest assets, model assets OK. |
| URL sanitizer probes | Exercised `sanitizeProjectUrl`, `researchAddress`, `withheldRule`, and `captureVisit` with private-service hosts, docs hosts, extensions, profiles, encoded paths, and query/cleanup cases. |
| Store and message probes | Exercised `validSavedMap`, `mapSummary`, `handleMessage`, `captureVisit`, duplicate folding, title updates, retention, and malformed stored data. |
| Fake-Chrome worker probe | Imported `background.js` with mocked Chrome APIs and stored a malformed map; `projects:status` returned a raw internal error. |
| Static navigation check | Inspected `openPage` in popup and Projects and searched all runtime files for `hashchange` or `popstate` handlers. |

## Findings

### 1. [High, privacy] Several Google private-service hosts are captured

**Evidence**

- `privateProvider` at `apps/extension/projects-capture.mjs:6` lists some Google account services (`drive`, `docs`, `calendar`, `contacts`, `myaccount`, `photos`) but omits other private Google services. `privateHost` at `:5` does not cover them either.
- Basic and rich probes both returned safe capture addresses for:
  - `https://pay.google.com/gp/w/home` -> `https://pay.google.com/gp/w/home`
  - `https://myactivity.google.com/product/youtube` -> `https://myactivity.google.com/product/youtube`
  - `https://takeout.google.com/takeout/browse` -> `https://takeout.google.com/takeout/browse`
  - `https://passwords.google.com/checkup` -> `https://passwords.google.com/checkup`
  - `https://one.google.com/about/plans` -> `https://one.google.com/about/plans`
- Root pages such as `https://passwords.google.com/` and `https://takeout.google.com/` happen to be blocked by the generic Google-root search filter at `:173-179`, not by a private-service rule. Deeper routes are captured.
- `apps/web/projects.html:57` says Thread always skips payments, password pages, and private addresses. These captures contradict that promise.

**Impact:** The extension can save URLs that reveal payment setup, account activity, data-export screens, password-checkup pages, and subscription pages. A saved URL and title are visible in history, the map, and backups even when page content is never read.

**Recommendation:** Add explicit private-host rules for `pay.google.com`, `myactivity.google.com`, `takeout.google.com`, `passwords.google.com`, and `one.google.com` (and review other known Google account hosts). Add allow/block probes for their root and inner routes. Consider a small shared list of private provider hosts instead of one large regex.

### 2. [Medium, usability/capture coverage] Public documentation pages are still blocked by docs, `.html`, read-the-docs, and settings paths

**Evidence**

- `isDocsContext` at `apps/extension/projects-capture.mjs:38-40` only treats a hostname starting with `docs.` or an exact `docs`/`reference`-style segment as documentation context.
- `docChatTerm` at `:35` does not accept file extensions such as `.html`. `privateAddressPath` at `:60-75` only exempts chat-like segments in docs context; other documentation terms such as `settings` and `users` still block.
- Both basic and rich probes returned no capture address for:
  - `https://docs.python.org/3/library/chat.html`
  - `https://docs.example.org/guide/chat.html`
  - `https://foo.readthedocs.io/en/latest/chat/guide`
  - `https://foo.readthedocs.io/en/latest/chat.html`
  - `https://docs.example.org/reference/settings/guide`
  - `https://docs.example.org/reference/users/guide`
- `reviewableAddress` at `:188` already recognizes `*.readthedocs.io` and several docs hosts for fragments, but `isDocsContext` does not use that list. `*readthedocs.io/en/latest/chat/` is still blocked as an AI-assistant path.

**Impact:** Public documentation about chat APIs, messaging libraries, settings, or user guides is skipped or loses its section identity. Users researching technical topics lose sources that the privacy rules are meant to allow.

**Recommendation:** Use one docs-host helper shared with `reviewableAddress` (including `*.readthedocs.io`), strip file extensions when matching docs chat terms, and allow public docs vocabulary such as `settings` and `users` when a docs segment or docs host is established. Keep credential and secret paths blocked. Add allow/block probes for these URL shapes.

### 3. [Medium, usability] “Map saved visits” does nothing when a Thread tab is already open

**Evidence**

- `openPage` in `apps/extension/popup.js:13-28` and `apps/web/projects.mjs:25-40` finds an existing tab whose URL matches `index.html` after removing the fragment. It then sends `tabs.update` with `{active: true, url: target}`, which changes the fragment without reloading the page.
- `popup.js:113` and `projects.mjs:243` call `openPage('index.html#captured')`.
- `apps/day/day.mjs:1295-1296` checks `location.hash` only once during `boot()`. A search of `apps/day`, `apps/extension`, and `apps/web` finds no `hashchange` or `popstate` listener.
- If `index.html` is already open (for example on the map view), clicking “Map saved visits” only changes its URL fragment. The captured-visits flow never starts. The same issue affects opening `index.html#sample` in an existing tab.

**Impact:** A common flow fails silently. Users click the main action in the popup or Projects page and see the existing Thread tab activate without the requested import or sample view.

**Recommendation:** Handle `#captured` and `#sample` on `hashchange` in the Thread workspace (and clear the hash after handling), or make `openPage` navigate in a way that reloads the existing page. Add a regression or browser test for reopen-with-fragment. The duplicated `openPage` code in popup and Projects is a good candidate for one shared helper.

### 4. [Medium, robustness] Malformed stored maps or events produce raw errors and break popup/Projects status

**Evidence**

- `openSteps` at `apps/extension/store.mjs:219-221` calls `.filter` on `map?.steps ?? []` without checking that `steps` is an array. `mapSummary` at `:223-236` also assumes each group is an object and reads `g.titleOverride`.
- Direct probe: `mapSummary({groups: [], steps: {}})` throws `((intermediate value) ?? []).filter is not a function`.
- Direct `handleMessage({type: 'projects:status'}, {events: [], settings, map: {groups: [], steps: {}}})` throws the same error. In a fake-Chrome worker probe, `projects:status` returned `{ok: false, error: '((intermediate value) ?? []).filter is not a function'}`. This raw message can appear in the popup/Projects load error.
- `badge` at `apps/extension/background.js:84-96` computes `mapSummary(map)` before its `try` block, so the same malformed map throws from `badge`. The `chrome.storage.onChanged` listener at `:288-290` calls `badge(...)` without awaiting or catching.
- With rich capture enabled, `projects:status` with `events: [null]` throws `Cannot read properties of null (reading 'id')` inside retention. The worker catch at `background.js:275-281` forwards any non-storage error message to the page unchanged.

**Impact:** One damaged or legacy map or event entry can make the popup and Projects page show an internal error, hide the capture card or retry UI, and make badge updates fail. Users cannot see or clear the rest of their data without repairing storage.

**Recommendation:** Make `openSteps`, `mapSummary`, retention, and snapshot filtering tolerate null/non-object entries and non-array steps/groups. Include `pending` calculation inside the badge `try`, catch errors from storage change badge refresh, and return one safe user-facing message from the worker for malformed stored data. Add malformed-storage probes to the fake-Chrome harness.

### 5. [Medium, architecture/validation] `validSavedMap` still accepts unbounded event text and top-level map fields

**Evidence**

- `validSavedMap` at `apps/extension/store.mjs:251-268` checks event `id`, `time`, `failed`, and URL fields, but not `pageTitle`, `title`, `description`, `query`, `headings`, or other event fields accepted by `day:save`.
- Probes accepted maps with an event `pageTitle` of 1,000,000 characters, an event `description` of 1,000,000 characters, a link with `a === b` (`apps/extension/store.mjs:368-373` only checks known IDs), a position key of 100,000 characters (`:389-396` only checks values), and a top-level `sources` array of 10,000 arbitrary pairs. The function returned `true` in every case.
- The comment at `:248-250` says validation enforces the backup-restorable map shape, but these fields are outside the contract. Large values can exhaust local quota on save, and backup import rebuilds events through `readDay`, which trims event titles and descriptions. A map accepted by save can therefore change after backup restore.

**Impact:** Internal pages or older stored maps can write oversized or malformed data that breaks quota or silently changes on backup. Self-links and unknown position keys are also persisted even though UI normalization removes them.

**Recommendation:** Define and enforce event text limits matching `readDay`/restore limits, reject self-links and hidden keys with equal IDs, require position keys to be known IDs, and validate or drop top-level UI fields such as `sources`, `revision`, `writer`, and `updated`. Add limits to the shared map limit table and tests to `eval/extension.mjs`.

### 6. [Low, usability/copy] The 2,000-visit cap is not disclosed

**Evidence**

- `EVENT_LIMIT = 2000` is applied in `retain` at `apps/extension/projects-capture.mjs:275-279`; untouched visits beyond the cap are silently dropped when new visits are saved.
- The welcome page (`apps/extension/welcome.html:36`), Projects privacy copy (`apps/web/projects.html:57`), and README do not mention a 2,000-visit cap. They describe only time-based retention and pages protected by names or steps.
- Probe with 2,005 fresh visits returned 2,000, proving the cap drops visits even inside the retention window.

**Impact:** A heavy browser-history user can lose older untouched saved pages without warning. The UI implies only the selected retention period applies.

**Recommendation:** State the cap in onboarding and privacy copy, for example “up to 2,000 recent visits; older untouched visits drop first.” If capacity is reached, consider showing a count or notice in Projects.

### 7. [Low, accessibility/recovery] Popup can hide the dismiss control for a persistent capture warning

**Evidence**

- On render with a persistent `captureError`, `popup.js:75` calls `showError(..., true)`, which shows `#clearError`.
- If the capture toggle request then fails, `popup.js:129-132` calls `showError(response.error)` with the default `canDismiss = false`, which hides `#clearError`. The persistent storage warning is still stored, but the user can no longer dismiss it from the popup until a successful re-render.
- Welcome errors (`welcome.js:30-34`) and popup notices use `role="status"` with polite announcements, while Projects uses `role="alert"` for the capture warning. Error text is not announced assertively in popup/welcome.

**Impact:** A failed toggle can remove the recovery control from a storage warning. Screen reader users may hear popup and onboarding errors later than expected.

**Recommendation:** Keep the dismiss button visible when the response failed because of a persistent capture error, or re-render status after the failure. Use `role="alert"` (or an assertive live region) for actionable errors.

## Verified areas with no finding

- Manifest privacy boundary is narrow: `storage`, `tabs`, `alarms`, optional `history` only, no host permissions, no content scripts, and a self-only CSP.
- Root account routes (`/bank/...`, `/console/...`, `/u/alice`, `/chat/...`) stay blocked; public article exceptions (`/wiki/Bank`, `/blog/console`, `/u/how-to-vote`) stay allowed.
- Path allowlist now rejects encoded quotes, percent, hash, ampersand, question mark, encoded separators, control characters, and double-encoded punctuation; plain semicolon paths work.
- `withheldRule` and `sanitizeProjectUrl` agree on docs `_settings` topic screening and on tested allowed/blocked classes.
- Storage read/write failures are caught in message handlers and return a friendly message with a persistent warning; recovery clears it. Settings changes avoid rewriting unchanged events.
- Late safe titles replace provisional titles, interstitial late titles remove the capture, unsafe titles are rejected, and folded duplicates still prune old visits.
- Saved map validation covers shared nested metadata limits, canonical HTTPS event URLs, duplicate reference lists, cross-type ID collisions, and failed-row URL shape; the 44-file package and server are outside this audit scope.
- `projects.mjs` refreshes history-permission state, guards stale loads, and provides clear controls; `renderSites` clears its pending timer.

## Missed opportunities

- No automated DOM or browser check exists for popup, welcome, Projects, or the `openPage`/fragment workflow. The current extension test is mostly pure logic plus source-string checks; a small Playwright-style smoke test would catch finding 3 and the dismiss-control regression.
- `escapeHTML` and `openPage` are duplicated in popup and Projects. One shared module would reduce drift and make a fix apply to both pages.
- Projects shows host-level exclusion and delete-all but no per-visit list/delete control; users cannot remove one sensitive saved page without excluding its whole site or deleting all captured visits.
- Google-root redaction currently reports “Search terms were withheld” for every non-search `*.google.com/` home page (`takeout.google.com/`, `one.google.com/`) because the search filter matches any Google root path. That is safe but inaccurate for diagnostics; a dedicated private-service rule would give clearer reasons.

## Not verified and limits

- No real Chrome or Chromium was available. Real service-worker lifecycle, event ordering, storage quota/session behavior, alarm scheduling, popup/welcome/Projects rendering, permission prompts, and tab update behavior were not executed. Fake-Chrome probes model logic only.
- Browser-level behavior of `tabs.update` with a changed hash and of the popup closing after tab activation was not executed.
- I did not run `npm test`, `scripts/package-extension.mjs`, or `eval/release.mjs`; another auditor owns shared delivery gates.
- Node 20/GitHub Actions was not run locally. Local checks used Node 24.22.1 and npm 11.19.1.
