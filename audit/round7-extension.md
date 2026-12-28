# Thread Round 7 Extension Audit

Scope: HEAD `320d381` on branch `freebuff/53da34a7453332e17f8f4e82`. This is a fresh, read-only audit of the Chrome extension and its pages: `apps/extension/*`, `apps/web/projects.*`, `apps/shared/extension-ui.mjs`, `manifest.json`, capture/privacy behavior in `packages/core/capture.mjs`, and `eval/extension.mjs`. I did not edit product, test, config, or script files. The only file written is this report. Node is v24.22.1 and npm is 11.19.1. No Chromium or Chrome binary is installed. I did not run `npm test`, release packaging, package-extension, perf, or anything that writes `dist/`.

## Checks and probes run

| Check / probe | Observed result |
| --- | --- |
| `node eval/extension.mjs` | Exit 0; `extension checks passed`. |
| `node scripts/check.mjs` | Exit 0; 55 modules, 134 local imports, 11 HTML assets, 4 JSON files, 7 manifest assets, model assets OK. |
| Private-host probe | `captureVisit` returned basic and rich events for `https://myaccount.example.com/`, `billing.example.com`, `payroll.example.com`, `hr.example.com`, `members.example.com`, and `vpn.example.com`; `sanitizeProjectUrl`/`researchAddress` allowed them and `withheldRule` returned `address`. |
| Public Google-root probe | `developers.google.com/`, `support.google.com/`, `cloud.google.com/`, `scholar.google.com/`, and `maps.google.com/` all returned `url: <host>/search`, `reopenUrl: null`, redactionReason `Search terms were withheld...`, title `Google search (query not saved)`; `captureVisit` returned `{skip:'redacted', rule:'address'}` for both rich modes. Inner `support.google.com/docs/answer/123` was allowed. |
| Local-host probe | `captureVisit` returned basic and rich events for `https://localhost.localdomain/` and `https://printer.home.arpa/`; `sanitizeProjectUrl` and `researchAddress` allowed both. |
| Stored-event probe | `pruneEvents` and `snapshotEvents` returned 6 of 6 malformed rows with ids `['ok', undefined, 'bad id!', 'dup', 'dup', 'failedstr']`; two rows shared id `dup` and one had non-boolean `failed: 'yes'`. `updateTitle(..., 'dup', 'Changed')` changed both `dup` rows. `mapKeptIds` returned `['dup']` for a map referencing `captureId: 'dup'`. |
| Rich-off tab-state review | `background.js:179-182` stores `url` and `reopenUrl` in `chrome.storage.session`; `background.js:313-315` calls `breakTabTrail()` only when `paused` is in the settings message; `store.mjs:124-125` keeps rich `reopenUrl` in pending challenge state; `projects.html:46` says turning rich capture off removes stored search terms, sections, and variants. |
| Welcome settings probe | `handleMessage({type:'projects:settings:set', settings:{onboardingDone:true, excludedHosts:['bad host','example.com'], days:30}})` returned `ok: true`, `value.onboardingDone: true`, `value.excludedHosts: ['example.com']`, and `rejectedHosts: ['bad host']`. |
| Docs coverage probe | `https://docs.stripe.com/payments`, `https://docs.example.org/payments/guide`, `.../billing/guide`, `.../orders/guide`, and `.../dashboard/guide` were blocked with rule `account`; docs authentication/profile paths remain allowed. |
| Source review | Read `packages/core/capture.mjs`, `apps/extension/store.mjs`, `background.js`, `popup.js/html`, `welcome.js/html`, `apps/web/projects.mjs/html`, `apps/shared/extension-ui.mjs`, `manifest.json`, and `eval/extension.mjs`. |

## Findings

### 1. [Medium, privacy] Common private account and enterprise subdomains bypass capture filters

`privateHost` at `packages/core/capture.mjs:6` checks fixed host labels (`accounts?`, `bank`, `health`, `portal`, `admin`, and others), and `privatePath` at `:8` checks path words. A root URL on a private-looking subdomain has no path word to trigger `privatePath`, and labels such as `myaccount`, `billing`, `payroll`, `hr`, `members`, and `vpn` are not in `privateHost`. `privateAddressPath` at `:79` only sees the path, so `/` passes. `sanitizeProjectUrl` at `:169` therefore returns a usable URL.

**Evidence**

```
captureVisit({url:'https://myaccount.example.com/', title:'Example page'}, basic) -> event
captureVisit({url:'https://billing.example.com/', title:'Example page'}, basic) -> event
captureVisit({url:'https://payroll.example.com/', title:'Example page'}, rich) -> event
captureVisit({url:'https://hr.example.com/', title:'Example page'}, basic) -> event
captureVisit({url:'https://members.example.com/', title:'Example page'}, rich) -> event
captureVisit({url:'https://vpn.example.com/', title:'Example page'}, basic) -> event
sanitizeProjectUrl('https://myprofile.example.com/') -> {reopenUrl:'https://myprofile.example.com/', ...}
withheldRule('https://myaccount.example.com/') -> 'address'
```

`account.example.com`, `admin.example.com`, `intranet.example.com`, and `portal.example.com` are blocked, showing the intended policy, but common personal/enterprise hostnames with a prefix or different label still pass. Other root-level personal hosts such as `orders.example.com` and `invoices.example.com` also passed in probes.

**Impact:** A personal account, billing, payroll, HR, member, VPN, or order portal with no private path word can have its URL and tab title saved, appear in maps and backups, and survive until retention. This is the same class of privacy gap as earlier provider omissions.

**Recommendation:** Add common private host labels or provider patterns (`myaccount`, `myprofile`, `billing`, `payroll`, `hr`, `members`, `vpn`, `orders`, `invoices`, and similar) to a centralized host policy table. Keep explicit public exceptions where a label is often public (for example, public help sites can be allowlisted by host and route). Add allow/block probes for root URLs and document the policy boundary.

### 2. [Medium, usability/capture coverage] Public Google product roots are rewritten to `/search` and dropped as Google searches

The generic Google-root guard at `packages/core/capture.mjs:188-193` applies to every host matching `(^|\.)google\.[a-z.]+$`. Its `isSearch` test is:

```
const isSearch = /(^|\.)google\.[a-z.]+$/.test(name) && /^\/(?:search|webhp)?$/.test(path);
```

The path group is optional, so `/` matches `isSearch` on every Google host, not only Google search hosts. The branch then returns `url: u.origin + '/search'`, `reopenUrl: null`, a search redaction reason, and the title `Google search (query not saved)`. `captureVisit` therefore skips the visit as `redacted`.

**Evidence**

```
https://developers.google.com/
  clean: {url:'https://developers.google.com/search', reopenUrl:null,
          redactionReason:'Search terms were withheld by your capture settings or the sensitive text filter.',
          title:'Google search (query not saved)'}
  captureVisit basic/rich: {skip:'redacted', rule:'address'}

https://support.google.com/
https://cloud.google.com/
https://scholar.google.com/
https://maps.google.com/
  -> same /search rewrite and redaction

https://support.google.com/docs/answer/123
  -> captureVisit returns a normal event with reopenUrl equal to the URL
```

`withheldRule` returns `address` for these roots, so the diagnostic also does not match the `redacted` skip reason.

**Impact:** Public Google product, support, developer, Scholar, and Maps root pages are silently skipped and mislabeled as search pages. This is common when a user opens a Google product home page while researching; the visit is lost even though inner paths and the same page with a path are captured. The redaction reason and title are also misleading.

**Recommendation:** Apply Google search redaction only to actual Google search roots/paths for the search host set (for example, regional `google.*` roots and `/search`, `/webhp`), not to every Google product root. Keep private providers blocked by `privateProvider` before this branch, allow public Google product roots or an explicit safe host set, and fix the title/reason. Add probes for `developers.google.com/`, `support.google.com/`, `scholar.google.com/`, and `www.google.com/` so the public/private distinction is explicit.

### 3. [Medium-Low, privacy] Local address checks miss `localhost.localdomain`, `*.localdomain`, and `*.home.arpa`

`packages/core/capture.mjs:163` rejects hosts without a dot, IPv4 literals, and suffixes `.local`, `.internal`, `.localhost`, `.onion`, `.lan`, and `.corp`. It does not reject `localhost.localdomain`, other `*.localdomain` names, or the RFC 8375 local-use domain `*.home.arpa`.

**Evidence**

```
captureVisit({url:'https://localhost.localdomain/', title:'Example page'}, basic/rich) -> event
captureVisit({url:'https://printer.home.arpa/', title:'Example page'}, basic/rich) -> event
sanitizeProjectUrl('https://foo.localdomain/') -> {reopenUrl:'https://foo.localdomain/', ...}
withheldRule('https://localhost.localdomain/') -> 'address'
```

Numeric loopback forms (`127.0.0.1`, `127.1`, `0x7f.0.0.1`, `2130706433`, bracketed IPv4-mapped IPv6) were rejected, so the gap is specific to these reserved/local names.

**Impact:** Local loopback or home-network pages served under these names can be saved and displayed as normal public research pages, contrary to the local-address privacy boundary.

**Recommendation:** Reject `localhost.localdomain`, `*.localdomain`, and `*.home.arpa` (or maintain an explicit reserved/local suffix list) in the same local-address guard. Add capture and `withheldRule` probes for both rich modes.

### 4. [Medium-Low, data integrity] Stored-event revalidation does not validate identity, duplicates, or flags

`storedEventAllowed` at `apps/extension/store.mjs:105-114` validates only URL fields (`canonicalPageAddress`) and whether a URL exists. It does not check that `id` is a safe string, that IDs are unique, that `time` is a valid integer, that `failed` is boolean, or that text fields are strings. `pruneEvents` keeps the result, and `snapshotEvents`/`projects:snapshot` expose it to the workspace and status count.

**Evidence**

```
input rows:
  ok:         id 'ok', valid URL
  no id:      missing id, valid URL
  bad id:     id 'bad id!', valid URL
  duplicate:  two rows with id 'dup' and different URLs
  failedstr:  id 'failedstr', failed:'yes' (not boolean), valid URL

pruneEvents(..., richCapture:true) ids:
  ['ok', undefined, 'bad id!', 'dup', 'dup', 'failedstr']
snapshotEvents(..., richCapture:true) ids:
  ['ok', undefined, 'bad id!', 'dup', 'dup', 'failedstr']

updateTitle(events, 'dup', 'Changed') -> both rows with id 'dup' get pageTitle 'Changed'
mapKeptIds({events:[{captureId:'dup', ...}], ...}) -> Set {'dup'}
```

**Impact:** Legacy or corrupted storage entries survive cleaning and appear in Projects counts and the workspace snapshot. Duplicate IDs make a later title update overwrite multiple different pages, and a protected capture ID can retain unrelated duplicate rows. Malformed IDs and non-boolean `failed` values violate the event contract that later map/save code expects. Normal captures generate safe IDs, so this is a durability/corruption path rather than a normal capture-path failure.

**Recommendation:** Validate stored rows during `pruneEvents`/`snapshotEvents` with the same event shape rules used by the map contract: safe unique string `id`, finite integer time in range, boolean `failed` when present, and string/limit-safe text fields. Drop or quarantine malformed rows and duplicate IDs before retention, and add regressions for duplicate-ID title updates and malformed IDs.

### 5. [Low-Medium, privacy] Turning rich capture off leaves rich URLs and search terms in session tab state

`projects.html:46` says turning rich capture off "removes stored search terms, sections, and variants from captured visits." `handleMessage` for `projects:settings:set` calls `pruneEvents`, which cleans the events array, but the background worker stores full rich URLs in `chrome.storage.session` at `background.js:179-182` (`url: result.event.url`, `reopenUrl: result.event.reopenUrl`). `safePendingUrl` at `store.mjs:124-125` also stores a rich `reopenUrl` in pending challenge state. `background.js:313-315` calls `breakTabTrail()` only when the settings message includes `paused`; a `richCapture: false` change does not scrub or normalize the session tab map.

For a rich Google search event, the session entry contains the full `/search?q=...` URL. For a section or variant event, it contains the fragment or `variant=` URL. After rich capture is turned off, a later title update on that tab can fail `pageAddressMatches` (`store.mjs:134-137`) because the current rich URL now reduces to a different basic URL, so the entry remains in session storage until navigation, tab removal, or browser restart. A pending challenge entry with a rich URL can likewise remain and cannot be cleared by a title update.

**Impact:** Search terms, section fragments, or variant parameters can remain in local session storage after the user turns rich capture off, until the tab closes or navigates. This contradicts the privacy control copy. Session data is not exposed in the UI, so impact is lower than event-store leakage, but it is still retained sensitive metadata.

**Recommendation:** When rich capture is turned off, scrub or normalize `chrome.storage.session` tab records (and pending challenge records) to safe basic URLs, or clear entries that cannot be normalized. Keep parent IDs only where still valid. Add a fake-Chrome worker regression that turns rich capture off while a rich tab entry and pending entry exist, then asserts no `q=`, fragment, or `variant=` remains in session state.

### 6. [Low, usability] Public documentation pages about payments, billing, orders, and dashboards are still blocked

The docs-context allowlist `docPublicTerm` at `packages/core/capture.mjs:38` includes chat, conversation, messages, assistant, threads, settings, users, auth/authentication, OAuth, accounts, and profiles. It does not include common public documentation topics such as payments, billing, orders, or dashboards. Even a `docs.` host is blocked when the path segment matches `privatePath`.

**Evidence**

```
docs.stripe.com/payments                  -> blocked, rule account
docs.example.org/payments/guide           -> blocked, rule account
docs.example.org/billing/guide            -> blocked, rule account
docs.example.org/orders/guide             -> blocked, rule account
docs.example.org/dashboard/guide          -> blocked, rule account
docs.example.org/authentication/guide     -> allowed
docs.example.org/profiles/guide           -> allowed
```

**Impact:** Developers and researchers lose public reference pages for payments, billing, orders, and dashboard topics on actual documentation hosts. This is a usability/capture-coverage gap, not a privacy bypass.

**Recommendation:** Extend the public documentation vocabulary for common public topics (payments, billing, orders, dashboard) while keeping credential actions (`login`, `signin`, `password`, `token`, `secret`, `settings/token`, and similar) blocked in all contexts. Add allow/block probes for docs hosts and non-docs account pages to preserve the privacy boundary. If the conservative policy intentionally skips all payment-related docs, document that exception in the UI copy so users understand why a public docs page is skipped.

### 7. [Low, usability/data consistency] Welcome settings can commit partial settings and `onboardingDone` before reporting a host error

`welcome.js:75-87` sends `onboardingDone: true`, `days`, `richCapture`, and `excludedHosts`, then after the response checks `response.rejectedHosts` and `response.overLimitHosts` and throws an error. The background handler (`store.mjs` `projects:settings:set`) validates and normalizes the hosts, writes valid hosts and `onboardingDone: true`, and returns `ok: true` with `rejectedHosts` or `overLimitHosts`.

**Evidence**

```
handleMessage({type:'projects:settings:set', settings:{
  onboardingDone:true, excludedHosts:['bad host','example.com'], days:30
}}, {events:[], settings:{onboardingDone:false, ...}}, 700000)

-> {ok:true,
    value:{paused:false, days:30, richCapture:false,
           excludedHosts:['example.com'], onboardingDone:true},
    rejectedHosts:['bad host'],
    effects:{events:[]}}
```

The welcome page normally catches the same invalid strings and the 100-host limit before sending because it uses the shared `normalizeHost`, so this is not common in the current UI. It remains a server contract and data-consistency gap for older clients, direct messages, or future validation changes.

**Impact:** If the handler rejects part of the input, the browser has already saved a partial settings object and marked onboarding complete while the welcome page shows an error and stays open. Closing the welcome page then hides setup guidance in the popup even though the user never completed setup.

**Recommendation:** Make `projects:settings:set` atomic with respect to rejected/over-limit hosts: return `ok: false` before effects when any entry is rejected, or do not set `onboardingDone: true` on a partial save. Keep the client-side checks, return the rejected host list, and add a contract regression for partial input.

## Verified clean areas

- Manifest boundary is narrow: `storage`, `tabs`, and `alarms` permissions; optional `history` only; no host permissions or content scripts; self-only strict CSP; popup/options/background references pass `check`.
- Existing listed Google private services and dashboards (`pay`, `myactivity`, `takeout`, `passwords`, `one`, `keep`, `tasks`, `meet`, `messages`, `wallet`, `security`, `classroom`, `hangouts`, `script`, `timeline`, `analytics`, `ads`, `search`, `mybusiness`, `voice`, Firebase console) are blocked in basic and rich mode with `withheldRule` `account`.
- LinkedIn `/in`, `/messaging`, `/feed`, and `/pub` routes are blocked; profile routes `/u`, `/members`, `/people` require a public article signal; public `/u/how-to-vote` and public Groups/Sites and messaging articles remain allowed.
- Public docs authentication, OAuth, accounts, and profiles pages are allowed while docs login/password-reset/token paths remain blocked; SQLite transaction documentation is allowed and classified clean.
- Numeric IPv4/loopback forms, IPv6/unsafe ports, credentials in URLs, malformed percent escapes, encoded separators/NUL, control/bidi characters, and blocked query/fragment shapes are rejected in tested cases.
- Stored events for now-blocked hosts (including legacy `pay.google.com` and malformed `%zz` URLs) are removed by `pruneEvents` and hidden from `snapshotEvents`/status in both rich modes; legitimate stored pages remain.
- Interstitial recapture works in challenge-first and challenge-after-provisional order in the fake-Chrome harness, including same-tab trail parent preservation; private challenge URLs leave no pending address; stale titles from another URL do not overwrite the current page.
- Instant duplicate folding returns the stored event ID; retention sorts unsorted arrays and keeps the newest visits plus protected old pages; the 2,000 cap behavior is tested.
- Revisioned `day:delete` rejects stale revisions and accepts the current/empty map; `day:save` rejects malformed, overlapping, failed-in-theme, and over-limit maps and strict URL/time/ID/self-parent shapes.
- Shared `openPage` reuses same-window tabs, updates hashes, and focuses another window when activating an existing tab; `escapeHTML` escapes quote/attribute characters.
- Projects uses alert semantics for load and toast errors, marks invalid host input with `aria-invalid`, focuses it, and clears it on input; popup keeps the dismiss control for persistent warnings and reports friendly storage errors; malformed map summaries and steps are tolerated.

## Architectural and test weaknesses

- **Privacy policy is still hand-maintained.** The policy is now in `packages/core/capture.mjs`, which is a good direction, but it is a large set of regexes and route checks without a provider/route table or shared fixture matrix. Findings 1–3 show omissions in host labels and local suffixes; a data-table policy with named rules and allow/block fixtures would make reviews and regression coverage more reliable.
- **`withheldRule` and capture redaction can disagree diagnostically.** Public Google roots return `address` from `withheldRule` while `captureVisit` skips them as `redacted`; `withheldRule` also reports `address` for many allowed paths, so it cannot be used alone to explain why a page was skipped.
- **DOM behavior is not executed by tests.** `eval/extension.mjs` has useful pure logic tests, source-string assertions, and a fake-Chrome worker, but no browser DOM test for popup, welcome, Projects, focus, dialog behavior, or window focus. Source assertions can pass without real keyboard/screen-reader behavior.
- **Storage/session cleanup paths are only partly covered.** Event cleanup is well tested, but rich-off session tab state has no regression test and no cleanup path.
- **Large-map and dynamic UI behavior is outside this audit.** Browser rendering, CSS, responsive layout, and actual Chrome window/tab behavior remain unverified.

## Missed opportunities

- Add per-visit delete or redaction in Projects. Users can exclude a whole site or delete all visits, but cannot remove one sensitive saved page.
- Show a near-cap warning or count when captured visits approach 2,000; welcome/Projects/README mention the cap, but popup only shows the retention period.
- Add a small browser/DOM smoke test for popup, welcome, and Projects (roles, focus, host validation, dismiss controls, window focus) outside the default dependency-free gate if needed.
- Replace hand-maintained host regex omissions with a centralized rule table and fixture-driven privacy tests.
- Add a settings-change test that asserts session tab state matches the documented rich-capture cleanup behavior.

## Unverified and limits

- No real Chrome or Chromium was available. Real service-worker lifecycle, event ordering between `tabs.onUpdated` URL/title callbacks, alarms, `chrome.storage` quota/session persistence, popup/welcome/Projects rendering and accessibility, permission prompts, and tab/window focus behavior were not executed. Fake-Chrome tests model logic only.
- I did not run `npm test`, `eval/release.mjs`, `scripts/package-extension.mjs`, or `eval/perf.mjs`; the parent agent and serialized delivery verifier own those gates.
- Node 20 and GitHub Actions were not run locally; local checks used Node v24.22.1 and npm 11.19.1.
