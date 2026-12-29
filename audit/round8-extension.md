# Thread Round 8 Extension Audit

Scope: HEAD `494df61` on branch `freebuff/53da34a7453332e17f8f4e82`. This is a fresh, read-only audit of `apps/extension/*`, `apps/web/projects.html`, `apps/web/projects.mjs`, `apps/shared/extension-ui.mjs`, `manifest.json`, extension-facing capture behavior in `packages/core/capture.mjs`, `apps/day/history.mjs`, and `eval/extension.mjs`. I inspected the current files directly; earlier audit reports were not used as proof. Node is v24.22.1 and npm is 11.19.1. No Chromium or Chrome binary is installed. I did not edit product, test, config, or script files. The only repository file written is this report. Probes used inline Node commands and `/tmp/ext-worker-probe.mjs`; nothing was written to `dist/`.

## Commands and probes run

| Check or probe | Observed result |
| --- | --- |
| `node scripts/check.mjs` | Exit 0. `check passed: 55 modules, 140 local imports, 11 HTML assets, 4 JSON files, 7 manifest assets, model assets OK`. |
| `node eval/extension.mjs` | Exit 0. `extension checks passed`. |
| Static page ID probe | `popup.js` 20 selector IDs, `welcome.js` 7, `projects.mjs` 30; all exist in their HTML, no duplicate IDs, dynamic `#id` selector present in welcome. |
| Camel-case and numeric private path probe | `sanitizeProjectUrl` returned usable events for `/login2`, `/signin2`, `/account2`, `/accountSettings`, `/userProfile`, `/billingDetails`, `/paymentMethods`, `/orderHistory`, `/myAccount`, `/chat123`, `/conversation2`, and `/messages2`; all had `withheldRule` `address`. By contrast `/my-account`, `/user-settings`, and `/user_settings` returned `null`. |
| Hyphenated and numbered host probe | Root URLs on `my-account.example.com`, `my-profile.example.com`, `account-login.example.com`, `user-login.example.com`, `customer-portal.example.com`, `employee-portal.example.com`, `billing-portal.example.com`, `hr-portal.example.com`, `payroll-portal.example.com`, `orders-portal.example.com`, `account2.example.com`, and `portal2.example.com` all returned usable URLs and `withheldRule` `address`. |
| `.hr` host probe | `https://www.example.hr/`, `https://vlada.gov.hr/`, and `https://hr.wikipedia.org/wiki/Hrvatska` returned `null`; `captureVisit` skipped them as `filtered` with rule `account`. `researchAddress('https://www.google.hr/search?q=test')` returned `null` even though `isGoogleSearchHost('google.hr')` is true. `https://example.com/hr/guide` stayed allowed. |
| Underscore host probe | `sanitizeProjectUrl('https://foo_bar.example.com/page')` returned a usable URL, but `normalizeHost('foo_bar.example.com')` returned `''`; `projects:exclude` returned `{ok:false,error:'Enter a site name such as example.com.'}` and `projects:settings:set` rejected it in `rejectedHosts`. |
| `pageAddressMatches` probe | Returned `true` for video A URL against base `https://www.youtube.com/watch`, HN item `?id=1` against `https://news.ycombinator.com/item`, `?page=2` against `https://example.com/list`, and an unknown fragment against homepage `https://example.com/`. Returned `true` for `https://sqlite.org/some-page?session=secret` against `https://sqlite.org/`; `sanitizeProjectUrl` collapses that withheld-query URL to `{url:'https://sqlite.org/',reopenUrl:null}`. Private URLs such as `/account/login` returned `false`. |
| Fake-Chrome worker: stale parameterized title | Tab 60 captured video A (`.../watch?v=AAAAAAAAAAA`, title `Video A`), then video B (`.../watch?v=BBBBBBBBBBB`, title `Video B`). Tab session stored `url:'https://www.youtube.com/watch'`, `reopenUrl: v=B`. A later title event with tab URL video A and title `Old title from video A` changed video B's saved `pageTitle` to `Old title from video A`. |
| Fake-Chrome worker: interstitial resolved by URL update | Tab 50 captured trail A (`https://sqlite.org/trail-a.html`). `https://sqlite.org/gate.html` with title `Just a moment...` stored pending state with `sameTabParentId` equal to trail A's event ID. A URL update to `https://sqlite.org/resolved-by-url.html` with title `Resolved by URL` captured the new event with no parent (`parent preserved false`). |
| Fake-Chrome worker: host exclusion and session state | Tab 70 captured `https://exclude-me.example.org/page`; `projects:exclude` returned `ok:true` and removed the local event, but session `thread.capture.tabs[70]` still held its `eventId`, `url`, and `reopenUrl`. The same residue remained after `projects:settings:set` with `excludedHosts` containing `other-excluded.example.org`. |
| Fake-Chrome worker: rich-off cleanup failure | With session `set` failing for the tabs key, `projects:settings:set` with `richCapture:false` returned `ok:true` and saved `richCapture:false`, but session tabs still contained `https://www.google.com/search?q=secret+term`. |
| Settings validation probe | `projects:settings:set` returned `ok:true` for `days: true` (stored `1`), `days: '7'` (`7`), and `days: 60`, `0`, `null`, `-1`, `1.5`, or `''` (all stored `90`). `paused:'true'` and `richCapture:'true'` stored `false`. With existing `excludedHosts:['keep.org']`, `days:14`, `paused:true`, `richCapture:true`, sending `{excludedHosts: undefined}` cleared exclusions, `{days: undefined}` reset days to `90`, and `{richCapture: undefined}` or `{paused: undefined}` reset those booleans to `false`. |

## Findings

### 1. [Medium, privacy] Camel-case, numbered, and hyphenated private names bypass capture blocking

`privatePath` at `packages/core/capture.mjs:8` matches terms only when surrounded by start, end, non-word punctuation, or `_`. Case-insensitive matching does not split camelCase, and digits count as word characters. `aiAssistantPath` at `:34` likewise requires `/` or end after its words. `privateHost` at `:6` matches only a complete dot-delimited host label, so hyphens and trailing digits inside a label also defeat it. `privateAddressPath` and `sanitizeProjectUrl` use those regexes at `capture.mjs:81-95` and `:171`.

**Evidence**

```text
sanitizeProjectUrl('https://example.com/login2')         -> reopenUrl https://example.com/login2, rule address
sanitizeProjectUrl('https://example.com/accountSettings') -> reopenUrl https://example.com/accountSettings, rule address
sanitizeProjectUrl('https://example.com/userProfile')     -> reopenUrl https://example.com/userProfile, rule address
sanitizeProjectUrl('https://example.com/billingDetails')  -> reopenUrl https://example.com/billingDetails, rule address
sanitizeProjectUrl('https://example.com/orderHistory')    -> reopenUrl https://example.com/orderHistory, rule address
sanitizeProjectUrl('https://example.com/myAccount')       -> reopenUrl https://example.com/myAccount, rule address
sanitizeProjectUrl('https://example.com/chat123')         -> reopenUrl https://example.com/chat123, rule address
sanitizeProjectUrl('https://example.com/my-account')      -> null (rule account)
sanitizeProjectUrl('https://example.com/user_settings')   -> null (rule account)

sanity: https://my-account.example.com/            -> usable root URL, rule address
        https://customer-portal.example.com/       -> usable root URL, rule address
        https://billing-portal.example.com/        -> usable root URL, rule address
        https://hr-portal.example.com/             -> usable root URL, rule address
        https://payroll-portal.example.com/        -> usable root URL, rule address
        https://account2.example.com/              -> usable root URL, rule address
        https://portal2.example.com/               -> usable root URL, rule address
```

**Impact:** Private account, profile, billing, payment, order, settings, and assistant pages on common camelCase, numbered, or hyphenated host and path conventions are captured with their URL and tab title. They appear in Projects, snapshots, maps, and backups until retention. This contradicts the privacy page copy that accounts, profiles, payments, and similar pages are always skipped. Separator-delimited routes such as `my-account`, `user-settings`, and `user_settings` show the intended policy.

**Recommendation:** Tokenize path segments and host labels before matching private terms: split camelCase and letter-digit boundaries, and split host labels on hyphens and underscores. Match private words per token while preserving the existing docs and public article exceptions. Add allow and block fixtures for camelCase, trailing-digit, and hyphenated forms on both paths and hosts.

### 2. [Medium-Low, privacy] Host exclusions do not scrub session tab records, and session cleanup failures are swallowed

Stored capture events are removed by `projects:exclude` and `projects:settings:set`, but `chrome.storage.session` tab records for the excluded host stay until the tab navigates, closes, pauses, turns rich off, clears visits, or the browser restarts. `background.js:315-323` only reconciles session state for `projects:clear`, the rich-off transition, and a `paused` settings key. Exclusion paths do not update session state. `saveTabState` and `clearTabState` at `background.js:123-129` catch and ignore every failure.

**Evidence**

```text
tab 70 captured https://exclude-me.example.org/page
projects:exclude {host:'exclude-me.example.org'}
  -> ok true, local events for host: []
  -> session thread.capture.tabs[70] still:
     {"eventId":"cmy84caqrxmqyjb","url":"https://exclude-me.example.org/page",
      "reopenUrl":"https://exclude-me.example.org/page","time":1798513231203}

tab 71 captured https://other-excluded.example.org/page
projects:settings:set {excludedHosts:['exclude-me.example.org','other-excluded.example.org']}
  -> ok true; session tabs[71] still holds the excluded URL

richCapture true, session tabs[72] holds https://www.google.com/search?q=secret+term
session.set for tabs throws; projects:settings:set {richCapture:false}
  -> response ok true, settings.richCapture false
  -> session tabs[72] still holds the query URL
```

**Impact:** A user who excludes a site, or turns rich capture off when session storage writes fail, still has that site's URL (and for rich entries its search terms, section fragment, or variant) in extension session storage. The privacy toast and page copy say the site is never saved and its visits are removed. Normal session writes usually succeed, so the exclusion residue is the main user-facing path; the swallowed rich-off failure is a related fail-closed gap.

**Recommendation:** Add one session-reconciliation helper that removes or tombstones tab entries whose host matches newly excluded hosts, and call it from `projects:exclude`, `projects:unexclude` as appropriate, and `projects:settings:set` host changes. Do not silently ignore failures of privacy cleanup: return a friendly warning or keep the capture error set when cleanup cannot write. Add fake-Chrome worker regressions for both cases.

### 3. [Medium-Low, data integrity and privacy boundary] Late-title address matching uses base and redacted URLs as identity

`pageAddressMatches` at `apps/extension/store.mjs:156-167` returns true if any of `info.url`, `info.reopenUrl`, `info.basic?.url`, or `info.basic?.reopenUrl` equals the address. `recordTitle` at `background.js:200` passes only `entry.url`, and `recordUrl` stores `event.url` for normal captures (`background.js:183-187`). For public-parameter pages that `event.url` is the clean base (`.../watch`, `.../item`, `/list`) while the identity is in `reopenUrl`. For withheld queries and fragments, `sanitizeProjectUrl` returns `info.url` as the site origin root with `reopenUrl:null` (`capture.mjs:193`).

**Evidence**

```text
pageAddressMatches('https://www.youtube.com/watch?v=AAAAAAAAAAA',
                   'https://www.youtube.com/watch', basic) -> true
pageAddressMatches('https://news.ycombinator.com/item?id=1',
                   'https://news.ycombinator.com/item', basic) -> true
pageAddressMatches('https://example.com/list?page=2',
                   'https://example.com/list', basic) -> true
pageAddressMatches('https://sqlite.org/some-page?session=secret',
                   'https://sqlite.org/', basic) -> true
pageAddressMatches('https://example.com/page#alice-smith',
                   'https://example.com/', basic) -> true
sanitizeProjectUrl('https://sqlite.org/some-page?session=secret')
  -> {url:'https://sqlite.org/', reopenUrl:null, redactionReason:'Privacy filter withheld unrecognized URL parameters.'}

worker: tab 60 captured video A then video B
  session entry: url 'https://www.youtube.com/watch', reopenUrl '...?v=BBBBBBBBBBB'
  title event: title 'Old title from video A', tab.url video A
  -> video B event pageTitle became 'Old title from video A'
```

**Impact:** The stale-title guard fails for pages that share a clean base URL, such as YouTube videos, HN items, paged lists, docs sections, and product variants. A title event from a different parameterized page can overwrite the wrong saved page title. Withheld-query and withheld-fragment URLs also match the site's homepage record because the redacted placeholder is `origin + '/'`. Titles are still cleaned by `cleanText`, so the exposure is misattribution and possible title transfer from a URL whose parameters current rules withhold, not raw query storage.

**Recommendation:** Separate canonical page identity from the redacted display placeholder. Store and compare the safe reopen identity (`entry.reopenUrl || entry.url`), and treat a result with `reopenUrl:null` as never matching (except where the raw URL is exactly the saved canonical base). Do not compare `info.url` when it is only the origin fallback. Add helper and worker tests for YouTube/HN/page parameters, different rich sections or variants on one base, and withheld query/fragment versus homepage.

### 4. [Low-Medium, trail continuity] An interstitial resolved by a URL update loses its trail parents

When a challenge page is pending, `recordUrl` stores `{eventId:null, url:pendingUrl, pending:true, sameTabParentId, linkParentId}` (`background.js:174-179`). When the resolved page arrives as a URL update instead of a title update on the same URL, `recordUrl` treats the tab as already known: `firstNavigation = !tabs[tabId]` is false (`background.js:163`), `recentParent(tabs, tabId, now)` returns `null` because the pending entry has no `eventId` (`background.js:139-144`), and `linkParentId` is also forced to `null` (`background.js:165-166`). The saved `sameTabParentId` and `linkParentId` fields on the pending entry are ignored. The title-update path in `recordTitle` does replay those parent IDs.

**Evidence**

```text
tab 50: https://sqlite.org/trail-a.html -> event E_A
        https://sqlite.org/gate.html, title 'Just a moment...'
          session[50] = {eventId:null, url:'https://sqlite.org/gate.html',
                         pending:true, tabId:50, sameTabParentId:E_A}
        https://sqlite.org/resolved-by-url.html, title 'Resolved by URL'
          event captured: no sameTabParentId
          parent preserved: false
```

**Impact:** When a browser challenge or redirect resolves by navigating to the final URL, the new page loses its same-tab trail parent and its opener link. The page is still captured; only the trail relationship is lost. This is the same class of bug the title-resolution path already covers.

**Recommendation:** In `recordUrl`, when the existing entry is pending, inherit its stored `sameTabParentId` and `linkParentId` (validated as safe IDs) instead of treating it as a fresh tab with no parent. Preserve those parents if the resolved URL is itself another interstitial. Add a fake-Chrome worker regression for URL-update resolution and opener-link resolution.

### 5. [Low-Medium, capture coverage regression] The `hr` private-host label blocks the Croatian ccTLD and Croatian language subdomains

`privateHost` at `packages/core/capture.mjs:6` includes `hr`. Because the pattern matches a complete final label (`(?:^|\.)hr(?:\.|$)`), every domain ending in `.hr` is treated as a private account host. It also blocks public hosts that use `hr.` as a language subdomain, such as `hr.wikipedia.org`. `isGoogleSearchHost`, `googleSearchDomains`, and `withheldRule` all inherit this block.

**Evidence**

```text
sanitizeProjectUrl('https://www.example.hr/')     -> null, rule account
sanitizeProjectUrl('https://vlada.gov.hr/')       -> null, rule account
sanitizeProjectUrl('https://hr.wikipedia.org/wiki/Hrvatska') -> null, rule account
captureVisit({url:'https://www.example.hr/', title:'Example'}, basic) -> {skip:'filtered', rule:'account'}
isGoogleSearchHost('google.hr') -> true
researchAddress('https://www.google.hr/search?q=test') -> null
```

**Impact:** All public websites under Croatia's `.hr` country-code domain, plus Croatian-language Wikipedia and other `hr.` subdomains, are silently skipped as account pages. This is a false positive from the round-7 host-label addition; there is no current test for `.hr` domains. `https://example.com/hr/guide` is unaffected because `hr` is a path segment, not a host label.

**Recommendation:** Match `hr` only when it is an internal subdomain label (followed by a dot), not when it is the final public suffix, or exclude known public suffixes such as `hr` from private host-label matching. Add allow probes for `www.example.hr`, `vlada.gov.hr`, `hr.wikipedia.org`, and rich `google.hr` search, and a block probe for `hr.example.com`.

### 6. [Low, privacy control mismatch] Underscore hostnames can be captured but cannot be excluded

`sanitizeProjectUrl` only requires a dot and rejects reserved suffixes and IP literals; it accepts a URL hostname containing an underscore (`new URL` permits it). `normalizeHost` at `packages/core/capture.mjs:100-119` allows only alphanumeric/hyphen labels, so `normalizeHost('foo_bar.example.com')` is `''`. The capture list, `projects:exclude`, and welcome/Projects host validation all use `normalizeHost`, so the user cannot add an exclusion for a host the capture path accepts.

**Evidence**

```text
sanitizeProjectUrl('https://foo_bar.example.com/page')
  -> {url:'https://foo_bar.example.com/page', reopenUrl:'https://foo_bar.example.com/page', title:'page'}
normalizeHost('foo_bar.example.com') -> ''
projects:exclude {host:'foo_bar.example.com'} -> {ok:false, error:'Enter a site name such as example.com.'}
projects:settings:set {excludedHosts:['foo_bar.example.com']}
  -> {ok:false, error:'These entries are not valid site names: foo_bar.example.com...', rejectedHosts:['foo_bar.example.com']}
captureVisit with excludedHosts:['foo_bar.example.com'] (stored settings can never hold it) -> event captured
```

**Impact:** Users cannot stop capture of a host whose saved visits are being recorded, even though the extension provides per-site exclusion. Underscore hostnames are uncommon but valid in some internal and legacy environments, and a URL with an underscore subdomain also bypasses the private host-label policy when no private word is present.

**Recommendation:** Use the same host contract on both sides: either reject underscore hostnames in `sanitizeProjectUrl` or accept them in `normalizeHost` and matching (`excluded`/`filterExcluded`). Add symmetrical allow/deny fixtures for capture, exclusion input, and saved host lists.

### 7. [Low, settings validation] Invalid or `undefined` setting fields are silently coerced or overwrite stored values

`normalizeSettings` at `apps/extension/store.mjs:27-34` coerces `days` with `Number(...)` and only then checks the retention list, and treats every other flag as `=== true`. `handleMessage` `projects:settings:set` at `store.mjs:541-576` spreads the incoming object over current settings before normalization; the host validation only handles a defined non-array `excludedHosts`, and `hosts` is only defined when `excludedHosts` is an array. An own `undefined` field therefore bypasses validation and overwrites the stored value in the spread.

**Evidence**

```text
handleMessage({type:'projects:settings:set', settings:{days:true}},  state) -> ok:true, value.days: 1
handleMessage({type:'projects:settings:set', settings:{days:'7'}},   state) -> ok:true, value.days: 7
handleMessage({type:'projects:settings:set', settings:{days:60}},    state) -> ok:true, value.days: 90
handleMessage({type:'projects:settings:set', settings:{days:0}},     state) -> ok:true, value.days: 90
handleMessage({type:'projects:settings:set', settings:{days:1.5}},   state) -> ok:true, value.days: 90
handleMessage({type:'projects:settings:set', settings:{paused:'true'}}, state) -> ok:true, value.paused: false
handleMessage({type:'projects:settings:set', settings:{richCapture:'true'}}, state) -> ok:true, value.richCapture: false

state: excludedHosts:['keep.org'], days:14, paused:true, richCapture:true
{excludedHosts: undefined} -> ok:true, excludedHosts: []
{richCapture: undefined}   -> ok:true, richCapture: false
{paused: undefined}        -> ok:true, paused: false
{days: undefined}          -> ok:true, days: 90
```

**Impact:** A malformed or unsupported retention value such as `days: 60` silently resets retention to 90 days, which lengthens data retention instead of rejecting the update. Invalid flags silently disable rich capture or pause capture. Chrome's JSON message serialization normally drops `undefined` properties, so the `undefined` overwrite is primarily a contract and direct-call risk today, but the type coercion is reachable from any future caller or UI bug. The current UI selects and checkboxes always send valid values.

**Recommendation:** Validate each provided setting field explicitly before merging: accept only retention values in `RETENTION_DAYS` as numbers (or clearly documented numeric strings), require booleans for flags, reject unknown or invalid values with `ok:false`, and merge only defined known keys. Add handler regressions for invalid values and own `undefined` keys.

## Verified clean areas

- `manifest.json` remains narrow: `storage`, `tabs`, `alarms`; optional `history` only; no host permissions, content scripts, externally connectable entry, web-accessible resources, or unknown keys; strict self-only CSP; all referenced pages and icons resolve in `check.mjs`.
- The limited `tabs` access matches the documented design: the worker reads only `changeInfo.url`, `changeInfo.title`, `tab.url`/`tab.pendingUrl`, and `openerTabId`; it does not inject scripts or read page content. `chrome.runtime.onMessage`/`onUpdated`/`onRemoved`/`onAlarm`/`onInstalled`/`onStartup` listeners are registered synchronously; no `onMessageExternal` or history listener is registered.
- Existing blocked routes still behave: listed Google private services, LinkedIn profile/messaging/feed/pub routes, AI assistant hosts, account/health/bank/console root routes, local-only names, numeric IPs, credentials in URLs, unsafe ports, encoded separators/NUL/control characters, and unknown query or unsafe fragments are rejected in probes and current tests. Public docs auth/payments/billing/orders/checkout topics, public thread paths, docs `_settings` topic names, safe public anchors, and Google search allowlist behavior remain intact apart from the `.hr` issue.
- Rich-off event cleanup removes stored queries, sections, and variants and keeps safe public parameters and failed rows; `redactRichEvents`, `pruneEvents`, and `snapshotEvents` agree in current tests. Stored event validation covers safe unique IDs, integer times, boolean flags, field limits, canonical URLs, and duplicate IDs; `validSavedMap` covers limits, references, failed rows, collisions, revisions, and backup-compatible fields across the existing collision suite.
- Message handlers are serialized through one promise queue; `day:save` and `day:delete` enforce revisions; invalid/over-limit host batches fail atomically before writes; unknown message types fail closed; storage read/write errors return one friendly message and set the persistent warning; successful title/settings writes clear it. The fake-Chrome worker regressions pass.
- Welcome, popup, and Projects pages have matching selector IDs and no duplicate IDs. Dynamic values inserted through `innerHTML` are escaped (`esc`/`escapeHTML`) or are numeric counts; text fields use `textContent`. Error notices use alert semantics, popup keeps the dismiss control for persistent warnings, Projects shows load recovery and capture warnings, and history permission cleanup is attempted in `finally` with a warning when access remains.
- `apps/shared/extension-ui.mjs` `escapeHTML` and `openPage` behave as tested; current page scripts use `api = globalThis.chrome?.runtime?.id ? chrome : null` and show a friendly error outside the extension.

## Architectural and test weaknesses

- **Policy remains hand-maintained regexes.** Findings 1, 5, and 6 show the tension between whole-label matching, word boundaries, ccTLD suffixes, and valid hostname characters. A small tokenized policy table with fixture-driven allow/block cases would make privacy and host exclusion more predictable.
- **Session state has no single reconciler.** Pause, clear, rich-off, host changes, and tab removal each patch `chrome.storage.session` separately, and `saveTabState`/`clearTabState` swallow failures. A reconcile-to-settings helper would close exclusions and error-reporting gaps together.
- **Page identity is conflated with display fallback.** `sanitizeProjectUrl` uses `origin + '/'` as the placeholder `url` for withheld queries/fragments, and `pageAddressMatches` treats it as a match target. Canonical reopen identity should be separate from redacted placeholders.
- **No sender validation on `onMessage`.** Same-extension delivery and the narrow manifest make this defense-in-depth only today, but checking `sender.id` and extension-page origin would keep the message protocol safe if content scripts or external access are added later.
- **Browser behavior is still not executed.** `eval/extension.mjs` has useful pure checks and a fake-Chrome worker, but no DOM harness for popup, welcome, Projects, focus, dialogs, or permission prompts; several checks are source-string assertions.
- **Missing regressions:** no tests cover camelCase/numbered/hyphenated private names, `.hr` domains, underscore host exclusion, parameterized stale titles, withheld-URL matching, URL-resolved interstitial parents, exclusion session residue, cleanup write failures, or invalid setting types.

## Missed opportunities

- Add a normalized host/URL policy matrix in `eval/extension.mjs` covering camelCase, digits, hyphens, underscores, ccTLD-shaped labels, and safe public exceptions so future policy edits cannot drift.
- Make a small fake-Chrome session reconciliation test suite, since session storage is where privacy residue currently hides.
- Consider a strict address-identity helper (`canonicalReopenIdentity`) shared by capture, stored-event validation, and title matching.
- Add a lightweight optional DOM/browser smoke path for the three extension pages outside the default dependency-free gate.
- Surface a near-cap warning in popup when saved visits approach 2,000; Projects/welcome already disclose the cap.

## Unverified and limits

- No real Chrome or Chromium was available. Real service-worker lifecycle, event ordering between URL/title callbacks, alarms, `chrome.storage` quota/session persistence, popup/welcome/Projects rendering and focus, permission prompts, and tab/window focus were not executed. Fake-Chrome probes model logic only and are not browser verification.
- I did not run `npm test`, `eval/release.mjs`, `scripts/package-extension.mjs`, or `eval/perf.mjs`; the parent agent and serialized delivery verifier own those gates. I ran only `node scripts/check.mjs` and `node eval/extension.mjs` plus isolated `/tmp` probes.
- GitHub Actions and Node 20 were not run locally; local probes used Node 24.22.1 and npm 11.19.1.
- `/tmp/ext-worker-probe.mjs` was created outside the repository for the worker probes and was not added to the repository.
