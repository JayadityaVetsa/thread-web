# Thread extension audit — round 3

Scope: current HEAD `c493862` on branch `freebuff/53da34a7453332e17f8f4e82`. This is a fresh, read-only review of `apps/extension/*`, `apps/web/projects.*`, `manifest.json`, extension packaging, and the extension import/permission paths. I did not trust earlier audit reports; every finding below was reproduced against the current code. The only repository file I wrote is this report. `node scripts/package-extension.mjs` regenerated the ignored `dist/thread-extension` folder.

No Chromium or Chrome binary is available here. Service-worker lifecycle, real `chrome.*` calls, alarms, popup/welcome/options rendering, permission prompts, and IndexedDB UI were not executed in a real browser.

## Commands and probes run

| Command / probe | Observed result |
| --- | --- |
| `node eval/extension.mjs` | Exit 0: `extension checks passed`. |
| `node scripts/check.mjs` | Exit 0: `check passed: 49 modules, 2 JSON files, 7 manifest assets, model assets OK`. |
| `npm test` | Exit 0; check, extension, held-out, and 15 regression scripts pass. |
| `node scripts/package-extension.mjs` | Exit 0: 43 files, 8.09 MB, 7 manifest assets, 29,528 model tokens; no `eval/`, `audit/`, `scripts/`, or hidden files packaged. |
| Static HTML/JS ID probe | popup 18 refs, welcome 7 refs, Projects 28 refs; 0 missing IDs. |
| Fake-Chrome background harness (`/tmp/thread-ext-harness.mjs`) | Verified capture, pause/resume, opener link, title updates, settings messages, status, and capture error clearing. Found late-title and sticky-error behavior below. |
| Fake-Chrome quota harness (`/tmp/thread-quota-harness.mjs`) | Simulated `QUOTA_BYTES` failure on `storage.local.set`. Capture failed, error key was not written, and `projects:status` returned `captureError: null` (detailed below). |
| Sanitizer/capture probes | Reproduced sensitive-path leaks, rich-off link loss, and validation issues below. |

## Findings

### 1. [High, privacy] Sensitive account, health, banking, and console pages are captured

`privatePath` (`apps/extension/projects-capture.mjs:7`) lists mostly singular words (`account`, `profile`, `prescription`, `patient`, `payment`, `auth`, and so on). `privateAddressPath` (`:35-38`) only runs when this regex matches the path. Many ordinary plural or related words never match, and `privateHost` (`:5`) cannot cover every bank, insurer, hospital, or app host. `sanitizeProjectUrl` (`:116`) therefore accepts these pages in both basic and rich capture.

Probe with `captureVisit({url, title:'Account summary'}, normalizeSettings({}), {time:1})` and the rich variant returned stored events for:

```text
https://www.mycreditunion.org/accounts/summary        basic=CAPTURED rich=CAPTURED  pageTitle="Account summary"
https://www.geico.com/claims/status                   basic=CAPTURED rich=CAPTURED  pageTitle="Claim status"
https://www.cityhospital.org/patients/123             basic=CAPTURED rich=CAPTURED  pageTitle="Patient portal"
https://www.mybank.com/accounts/123                   basic=CAPTURED rich=CAPTURED  pageTitle="Accounts overview"
https://www.example.org/authentication/step1          basic=CAPTURED rich=CAPTURED  pageTitle="Sign in"
```

Additional paths that `sanitizeProjectUrl(url)?.reopenUrl` returns instead of `null`:

```text
/profiles/alice, /payments/card, /prescriptions/123, /invoices/2026,
/banking/transfer, /appointments/123, /statements/2026, /receipts/42,
/claim-status, /claim/123, /notifications
```

Cloud console pages also get through because neither the host labels nor the paths match:

```text
https://console.aws.amazon.com/ec2/home                 => captured
https://console.cloud.google.com/compute/instances      => captured
https://cloud.digitalocean.com/droplets                  => captured
https://app.netlify.com/teams/x/overview                 => captured
```

This contradicts README and UI promises that accounts, banking, health/patient pages, and admin/intranet pages are always skipped. The article exception (`articleSlug`) does not explain these results: the sensitive word never matches `privatePath` in the first place.

**Recommendation:** Expand `privatePath` with plural/related forms (`accounts?`, `profiles?`, `payments?`, `prescriptions?`, `patients?`, `appointments?`, `claims?`, `invoices?`, `receipts?`, `statements?`, `banking`, `authentication`, `auth(?:entication)?`, and similar), and add explicit tests for both allowed public articles and blocked account/health/billing paths. Consider host labels such as `console`, `app`, and `cloud` carefully, or document that automatic host/path filtering cannot catch every private app. Review whether broad path terms should block more before capture.

### 2. [High, data loss] Turning rich capture off breaks safe public parameters

`redactRichEvents` (`apps/extension/store.mjs:101-116`) rebuilds a rich event using `sanitizeProjectUrl(event.url || event.reopenUrl, [])`. For events whose safe identity lives in a public parameter, `researchAddress` stores `event.url` as the base address and `event.reopenUrl` with the safe parameter. `event.url` is chosen first, so turning rich capture off loses the video/item/page identity.

Probe:

```text
https://www.youtube.com/watch?v=dQw4w9WgXcQ
  rich event: { url: "https://www.youtube.com/watch",
                reopenUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
                title: "youtube.com", rich: true, exactKind: "Page" }
  redactRichEvents result: { url: "https://www.youtube.com/watch",
                             reopenUrl: "https://www.youtube.com/watch",
                             title: "watch" }
  basic capture direct: reopenUrl "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
```

The same probe changed `https://news.ycombinator.com/item?id=12345` to `/item` and `https://example.org/list?page=2` to `/list`. `forgetResearch` (`apps/extension/projects-capture.mjs:201-210`) uses the same `event.url || event.reopenUrl` order and produces the same result.

Trigger paths are real: `projects:settings:set {richCapture:false}` returns cleaned `effects.events`; background startup/alarm `maintenance()` calls `pruneEvents` and writes changed events (`apps/extension/background.js:10-14,66-71`). After a user turns rich capture off, previously captured YouTube/HN/page links become generic or dead links.

A simple swap to `reopenUrl || url` is not sufficient: rich Section/Variant events keep the clean base in `event.url` and the fragment/variant in `reopenUrl`; sanitizing `reopenUrl` would return `reopenUrl: null` and drop the event. Choose the candidate that sanitizes to a reopenable URL (prefer `reopenUrl` when it is a safe public-parameter URL, otherwise use `event.url`). Also preserve `failed: true` rows with `reopenUrl: null`; current redaction keeps `failed` but overwrites `reopenUrl` with a base URL (probe: failed YouTube row became a reopenable `/watch` row).

**Recommendation:** Add a shared helper that tries the safe public-parameter candidate and falls back to the base URL, preserve failed-row semantics, and apply it in both `redactRichEvents` and `forgetResearch`. Add regression tests for YouTube, HN item, page/p, docs Section, product Variant, and failed rows.

### 3. [Medium, silent failure] Capture error status may not be stored at quota, and it is sticky

`noteCaptureError` (`apps/extension/background.js:8-14`) writes `{time}` to `thread.capture.error` using `storage.local.set`. When local storage is full, that write fails too and the error is swallowed. The quota harness fills events until `storage.local.set` rejects with `QUOTA_BYTES`; after the next capture attempt:

```text
events stored: 4; keys: [thread.capture.settings, thread.capture.events]
after overflow keys: [thread.capture.settings, thread.capture.events]
error key: undefined
status captureError: null
```

Only console warnings appear; popup and Projects show no warning (`apps/extension/store.mjs:315-319`, `apps/extension/popup.js:67-68`, `apps/web/projects.mjs:80-85`). The feature meant to surface quota failures cannot surface the most likely failure.

Separately, a stored error is not cleared by successful settings changes or by **Delete saved visits** (`projects:clear`). The fake-Chrome harness set `thread.capture.error`, sent a successful `projects:settings:set {richCapture:true}`, and `projects:status` still returned `captureError: {time:5,...}`. `projects:clear` (`apps/extension/store.mjs:387-388`, `background.js:216-219`) also leaves it. It clears only on the next successful `recordUrl` (`background.js:133`) or `maintenance()` (`:71`), and clearing succeeds even if the underlying storage condition remains. Popup gives capture errors no retry/clear action.

**Recommendation:** Keep the last capture error in `chrome.storage.session` (not subject to local quota) or trim/evict non-protected expired events before retrying the write; expose a retry/clear action in popup and Projects; clear the error after successful settings changes and clear/delete actions; test quota failures and recovery with a fake-Chrome harness.

### 4. [Medium, UX/data quality] Late tab titles rarely replace an initial title

`updateTitle` (`apps/extension/store.mjs:140-154`) keeps the first non-empty title whenever it differs from the slug or host:

```js
if (e.pageTitle && e.pageTitle !== e.title && e.pageTitle !== hostOf(e.reopenUrl)) return e;
```

The fake-Chrome harness captured tab 1 with `Write-Ahead Logging`, then sent a title-only update `Write-Ahead Logging — SQLite`; stored `pageTitle` remained `Write-Ahead Logging`. A direct probe with `pageTitle: 'Loading…'` and a late real title also kept `Loading…`. Dynamic titles (single-page apps, loading placeholders) and any stale browser title captured alongside the URL are never corrected. This matters if Chrome sends the previous document's title with the URL change, because the first title is then not provisional.

**Recommendation:** Treat raw captured titles as provisional. Replace them with any later safe, non-interstitial tab title for non-query events (raw events have no user `titleOverride`). Add tests for a placeholder and a meaningful title update, and keep the interstitial-removal behavior.

### 5. [Low/Medium, retention] Folded duplicate visits skip retention cleanup

`addVisitResult` returns immediately on an instant duplicate (`apps/extension/store.mjs:125-127`) without calling `retain`. Probe with `days:14`, an event 30 days old, a page event 10 seconds old, and a duplicate of that page now:

```text
folded true
ids [ 'old', 'cmy6yeyqiuk38dp' ]
old retained true
```

`recordUrl` writes that returned list (`background.js:130-131`), so expired raw events stay in local storage until a non-duplicate capture or the 6-hour maintenance alarm. Rich-off redaction is still applied, but expiry is not.

**Recommendation:** Run the same `redactRichEvents` plus `retain` pipeline before returning the folded path, and test that a folded duplicate still removes expired events and dangling parent IDs.

### 6. [Low, validation] Malformed `excludedHosts` clears all saved exclusions

In `handleMessage('projects:settings:set')` (`apps/extension/store.mjs:335-370`), a non-array `excludedHosts` is spread into `normalizeSettings`; `exclusions()` turns it into `[]`. Probe on a state with `excludedHosts: ['keep.org']` and message `{type:'projects:settings:set', settings:{excludedHosts:'oops'}}`:

```text
ok true, value.excludedHosts []
```

The current UI sends arrays, so this is message-validation hardening rather than a normal click path. Reject a non-array value with an error or ignore it and keep existing exclusions. Also `projects:exclude`/`unexclude` (`store.mjs:371-386`) copy raw events without running `pruneEvents`, so expired or rich-stale rows can be written back on exclusion/removal actions.

### 7. [Low, navigation] A preliminary non-HTTPS tab update drops the opener link

In the fake-Chrome harness, opening tab 3 from tab 1 with an `about:blank` update, then navigating to `https://sqlite.org/walformat.html`, stored the page with `linkParentId: undefined`. `recordUrl` treats any first `onUpdated` entry as the first navigation (`background.js:116-119`); the skipped `about:blank` creates a tombstone, so the first real page never attaches to its opener. Whether Chrome emits such a preliminary update depends on the navigation path, so this is an edge case, not a confirmed common failure.

**Recommendation:** Separate "tab entry exists" from "tab was genuinely skipped/private"; keep the opener pending across initial non-HTTP/empty updates while still breaking links across paused/private/filtered pages. Cover with a harness test.

### 8. [Low, compatibility check] Manifest minimum Chrome 109 vs `alarms.create` Promise form

`manifest.json` declares `minimum_chrome_version: "109"`, while Chrome's current documentation lists the Promise form of `chrome.alarms.create()` as Chrome 111+. `ensureAlarm` awaits `chrome.alarms.create(...)` without a callback (`apps/extension/background.js:60-64`). On Chrome 109/110 the callback-less call may still create the alarm while returning `undefined`, and the `try/catch` would hide a rejected call; I could not test Chrome 109 here. Confirm whether the alarm is actually created on 109/110, or raise the minimum version, or pass a callback when no Promise is available.

## Usability and missed opportunities

- **No capture-error recovery in UI.** Popup shows the error text but no Retry/Clear button; Projects shows a warning without an action. The badge only shows pending steps, so capture failure is easy to miss.
- **Persisted `tabId` on raw events.** `captureVisit` adds `tabId` when provided (`store.mjs:83`), and background always provides it; raw stored events keep the browser tab identifier even though product code does not use it. Dropping it reduces session-link metadata.
- **Broad capture scope.** The `tabs` permission and `onUpdated` listener capture every tab; onboarding now discloses this, but there is no active-tab-only or per-site allowlist mode. This is the main privacy/control improvement left.
- **No raw capture or settings export/import.** Only map backups are portable; users cannot move captured visits/settings between browsers or inspect all saved raw rows from the extension UI (Projects shows site counts, not individual saved visits).
- **Copy precision.** README says options "lists saved visits" (the page shows counts by site and map summaries), says tracking/fragments/unknown parameters are "removed" (unknown-parameter pages are skipped in basic capture), and the Projects rich toggle says only search terms are removed when sections/variants are also stripped. None is a privacy leak, but the wording should match behavior.
- **No checked-in background-worker test.** Extension tests exercise pure store helpers only; a fake-`chrome` harness like the one used above would have caught findings 3 and 4 and should be added under `eval/`.
- **Repeated title events are not coalesced.** Every title change enqueues a full read/map/write task on the serial queue; chatty SPAs or title animations can create backlog and redundant storage writes.

## Not verified

- Real Chrome/Chromium runtime, MV3 service-worker termination/restart, `chrome.alarms`, `chrome.storage.local`/`session` quota and persistence, popup/welcome/options rendering, tab events, `chrome.permissions` prompts/removal, and history UI import.
- Real Chrome 109/110 `chrome.alarms.create` behavior.
- Package installation/loading in Chrome and GitHub Actions.
