# Thread Extension Audit

Scope: `manifest.json`, `apps/extension/*`, `apps/web/projects.*`, `apps/day/history.mjs`, and the extension hooks in `apps/day/day.mjs`. Read-only audit: no product code was changed.

## Tests Run

- `node scripts/check.mjs` -> **PASS** (72 files).
- `node eval/extension.mjs` -> **PASS** (extension checks passed).
- Inline Node probes (no repo files created) against `store.mjs` and `projects-capture.mjs`: duplicate folding, late title sanitization, settings/host normalization, rich-mode off, exclusion behavior, Google locales, retention boundaries, malformed messages.
- Static checks: manifest parses as JSON; all four icon files exist with the declared sizes; every `$('#id')` selector in `popup.js`, `welcome.js` and `apps/web/projects.mjs` exists in its HTML; grep found no network calls (`fetch`, XHR, WebSocket, sendBeacon) in extension code.
- **Not run:** real Chrome/Chromium. No browser is installed here, so MV3 worker lifecycle, tab events, permission prompts and `chrome.storage` behavior were not executed. `eval/extension.mjs` does not import `background.js`.

## Verified Defects

### 1. HIGH - Late tab title bypasses the `cleanText` filter and can store sensitive text
- Where: `apps/extension/background.js:122-129`; compare `apps/extension/store.mjs:100-112`.
- `updateTitle()` calls `cleanText(rawTitle, 180)` and returns the list unchanged when the text is rejected (for example text with `@`, a URL, long tokens or "password"). The background's second pass then uses `String(title).trim().slice(0, 180)` directly, without `cleanText`, and writes it whenever `pageTitle === title || pageTitle === host`.
- Probe: event slug `some article`; raw late title `user@example.com password reset 1234567890123456`. `updateTitle` kept `some article`, but the second-pass condition evaluated true and would write the raw title. Expected: only cleaned titles reach storage. Fix by removing the second pass or routing it through `cleanText`.

### 2. HIGH - Opening the sample map deletes the saved extension map
- Where: `apps/day/day.mjs:248`; triggered from `apps/extension/welcome.js:46-50` (`index.html#sample`); popup shows "Get started" while `onboardingDone` is false (`apps/extension/popup.js:73`).
- `start(..., demo=true)` runs `state=null; await chrome.storage.local.remove(captureKey)` with no warning. A user can capture pages and create a map from the popup while onboarding is still incomplete, then open "Get started" -> "See a sample map"; the saved map is removed. Expected: keep the saved map or ask before replacing it.

### 3. MEDIUM - Folded duplicate visits leave a ghost event id in the tab trail
- Where: `apps/extension/store.mjs:92-93`, `apps/extension/background.js:102-105`.
- `addVisit()` returns the old list when the same non-search URL repeats within 60 s; the new event id is not stored. The background still sets `tabs[tabId].eventId = result.event.id`. Probe: stored ids `['e1']`, background would set tab state to `e2`. Later `recordTitle` cannot find `e2`, and the next page gets `sameTabParentId: e2` which is missing from stored events, so the link is lost. Fix: return the stored event (or its id) from the add step and record that id.

### 4. MEDIUM - Turning off search terms does not remove stored Google queries
- Where: `apps/extension/store.mjs:184-194`; UI switch `apps/web/projects.mjs:103`; existing unused `forgetResearch()` in `apps/extension/projects-capture.mjs:152-156`.
- Probe: state contains a Google query event (`private medical question`); `projects:settings:set {richCapture:false}` returns `effects.events` still containing `query`, `reopenUrl` with the query, and `pageTitle`. `projects:snapshot` still returns it.
- The UI says "Off saves only clean addresses". That is true for future visits, but users may expect existing search terms to be removed. At minimum warn clearly; better offer/perform redaction using `forgetResearch` and test it.

### 5. MEDIUM - Onboarding silently drops excluded-site entries given as URLs or paths
- Where: `apps/extension/welcome.js:10-11, 20-31`; `apps/extension/projects-capture.mjs:33-39`; `apps/extension/store.mjs:184-194`.
- `hostsFrom()` only trims and splits lines. `exclusions()` rejects anything containing `://` or `/path`. Probe: `['https://mail.example.com/', 'example.org/path', 'bank.example.com']` -> saved `excludedHosts: ['bank.example.com']`; response is still `ok: true` and the page gives no feedback. A user can believe a site is excluded when it is not. Normalize each line with `addExcludedHost()` or report rejected lines.

### 6. MEDIUM - Rich Google capture only works for a hard-coded list of country domains
- Where: `apps/extension/projects-capture.mjs:121, 135-140`.
- Probe: `researchAddress('https://www.google.com.br/search?q=sqlite+locks')` returns a redacted base object with no `query`; `google.co.jp` and `google.co.uk` work. The welcome/projects copy says clean "Google search wording" without mentioning countries. Many locales silently lose search terms. Widen the host pattern (for example any `google.<tld>` and `google.co.<tld>`, matching the basic-mode regex) and add a test.

### 7. MEDIUM - Saved exclusion `www.example.com` does not exclude `example.com`
- Where: `apps/extension/store.mjs:36-41`; `apps/extension/projects-capture.mjs:41-44`.
- Probe: `addExcludedHost(base, 'https://www.Example.com/foo')` -> `['www.example.com']`; capturing `https://example.com/docs/page` still saves the visit because matching is exact host or subdomain. A user pasting a `www` URL expects the site to be excluded. Normalize a leading `www.` or explain/store the parent domain; add a test.

### 8. LOW/MEDIUM - Excluded-host limit and validation edge cases
- Where: `apps/extension/store.mjs:40, 196-206`; `apps/extension/projects-capture.mjs:33-39`.
- Probe A: with 100 excluded hosts, `projects:exclude` for a new host returns `ok: true`, keeps 100 hosts and does not include the new host. The projects page then toasts success. Fix: reject or cap with a clear error.
- Probe B: re-adding an already excluded host in URL form (`https://www.Example.com/foo` when `www.example.com` exists) returns `{ok:false, error:'Enter a site name such as example.com.'}` because the duplicate check compares the raw message string. Normalize before comparing.
- Probe C: single-label hosts such as `com` pass `exclusions()`; probe shows excluding `com` filters `example.com`. Require a dot (or document the behavior) except for intentionally supported names.

### 9. MEDIUM (source-level, runtime not tested) - `openerTabId` is reused for later navigations
- Where: `apps/extension/background.js:91, 158-166`.
- `tab.openerTabId` stays set for the lifetime of a tab. `recordUrl()` builds `linkParentId` from the opener tab on every URL update, even when the tab already has its own `sameTabParentId`. An unrelated later navigation in that tab within 30 minutes can be linked to the opener tab's latest page. Use the opener only for the first recorded navigation (no `sameTabParentId`), and add a unit test once this logic is extracted.

### 10. LOW (source-level) - Pausing capture does not break the tab trail
- Where: `apps/extension/background.js:86-100`.
- `recordUrl()` returns at line 88 when paused and leaves the previous event in `chrome.storage.session`. After resuming, a page visited within 30 minutes can inherit a `sameTabParentId` from before the pause, linking across a paused/private interval. Clear tab trail state when pausing or on resume.

## Risks / Untested

- **No real-browser validation.** MV3 service worker lifetime, `chrome.tabs.onUpdated` ordering, alarm behavior, `chrome.permissions.request` user-gesture timing in `apps/day/history.mjs`, popup sizing and accessibility were not run in Chrome.
- **Background logic is untested by `eval/extension.mjs`.** All findings in `recordUrl`, `recordTitle`, tab state and storage writes have no automated coverage.
- **Extension startup can fail blank.** `apps/day/day.mjs:958-960` awaits `exclusions()` at top level outside any `try`. If the background message fails, the module stops before `home()`/`draw()`, leaving an empty page with no error UI.
- **Silent capture failures.** The background `serial()` helper swallows task errors (`apps/extension/background.js:11`), so storage quota or write errors during tab capture lose visits with no visible signal.
- **History import cleanup.** `apps/day/history.mjs` throws from `finally` if removing the permission fails, so a successful read can end in an error screen; the gesture-dependent permission flow was not run.
- **`tabs` permission install warning may mention browsing history**, which could surprise users given the "only when you ask" copy for Chrome history. Verify in Chrome.
- **Large storage / incognito.** Storage quota with 2,000 rich events plus a map, and incognito behavior, were not tested.

## Usability Issues

- New-user onboarding prechecks "Include search terms" (`apps/extension/welcome.html:37`, `welcome.js:64`), so pressing "Start using Thread" without reading opts into saving Google queries, while `DEFAULT_SETTINGS.richCapture` is `false`. This is a privacy-by-default concern; make it an explicit choice.
- Adding an excluded site immediately deletes that site's saved visits with no confirm or undo (`apps/web/projects.mjs:106-114, 126-133`), while "Delete saved visits" has a confirmation dialog. Offer undo or confirm before removal.
- If saving a toggle or retention value fails on the Projects page, the control stays in the new state after the error toast (`projects.mjs:95-104`). Popup reverts its toggle on failure (`popup.js:81-91`); Projects should reload/revert too.
- When a map has pending steps, the popup shows both the Resume card and the Map card with two ways to open the same map (`popup.js:46-60`). Consider one primary action and a secondary shortcut.
- After onboarding, the "Get started" footer button is hidden (`popup.js:73`), so users cannot reopen the guide from the popup.
- Popup status and notice changes are not announced (`#status`, `#notice` lack `role="status"`/`aria-live`); screen reader users may miss capture state and error messages.

## Missed Opportunities

- Add per-site exclusion undo/history and a clear warning that existing visits will be removed.
- Extract tab-tracking and title-update logic from `background.js` into `store.mjs` so Node tests cover duplicate folding, paused trail breaks, opener links and sanitization.
- When rich capture is turned off, show a choice: "Keep old search terms" or "Remove saved search terms", and use `forgetResearch`.
- Add a short "how capture works" summary in the popup (what is stored, what is always skipped, how to pause).
- Normalize host entry in one shared helper used by onboarding, Projects and background messages.

## Top 3 Recommended Fixes

1. **Close the late-title privacy hole and fix duplicate ids:** route all title updates through `cleanText`/`updateTitle`; make `addVisit` return the stored event/id so tab state never points to a dropped event; add regression tests.
2. **Protect the saved map during demo:** do not remove `thread.day.capture` when starting the sample, or ask for confirmation; test the extension demo path.
3. **Harden exclusions and rich-mode changes:** normalize URL/path host entries everywhere, report rejected/over-limit entries, define `www` behavior, and purge or explicitly warn about stored queries when search terms are turned off.
