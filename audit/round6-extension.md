# Thread Round 6 Extension Audit

Scope: HEAD `941657d` on branch `freebuff/53da34a7453332e17f8f4e82`. This is a fresh, read-only audit of the Chrome extension and its pages: `apps/extension/*`, `apps/web/projects.*`, `manifest.json`, and `eval/extension.mjs`. I inspected the current files and used targeted Node probes; I did not rely on earlier audit reports as proof. Node is v24.22.1 and npm is 11.19.1. No Chromium or Chrome binary is installed. I did not run `npm test`, release packaging, package-extension, perf, or any command that writes `dist/`.

Only `audit/round6-extension.md` was written.

## Checks and probes run

| Check / probe | Observed result |
| --- | --- |
| `node eval/extension.mjs` | Exit 0; `extension checks passed`. |
| `node scripts/check.mjs` | Exit 0; `check passed: 53 modules, 122 local imports, 11 HTML assets, 4 JSON files, 7 manifest assets, model assets OK`. |
| Private Google host probe | `classroom.google.com/c/abc123`, `hangouts.google.com/webchat/start`, `script.google.com/home/projects/123`, `console.firebase.google.com/project/demo/overview`, `timeline.google.com/maps/timeline`, `groups.google.com/g/team-notes`, and `sites.google.com/view/team` all returned safe capture addresses in basic and rich mode. `withheldRule` returned `address`. |
| Public docs probe | MDN `.../docs/Web/HTTP/Authentication`, Django `.../topics/auth/`, GitHub `.../authentication/...` and `.../oauth-apps/...`, and docs paths containing `profiles`, `accounts`, `auth`, `authentication`, or `oauth.html` were blocked with rule `account`. Docs paths containing `chat.html`, `settings.html`, `users.html`, `sessions.html`, and `permissions.html` were allowed. |
| Profile / messaging probe | `https://www.linkedin.com/messaging/`, `.../messaging/thread/123`, `.../in/jane-doe`, `https://example.com/u/jane-doe-software-engineer-portfolio`, and `https://example.com/members/john-doe-product-designer-portfolio` all returned safe capture addresses. |
| Legacy stored-event probe | A stored basic event for `https://pay.google.com/gp/w/home` survived `pruneEvents`, `snapshotEvents`, `projects:status` count, and `projects:snapshot` with both `richCapture: false` and `richCapture: true`. |
| Saved-map URL probe | Maps with event URLs `https://user:pass@sqlite.org/wal.html`, `https://user@sqlite.org/wal.html`, `https://sqlite.org/%zz`, `https://sqlite.org/a%00b`, `https://sqlite.org/a%2Fb`, and `https://pay.google.com/gp/w/home` returned `validSavedMap: true` and normalized without error, but `readDay` threw `No eligible pages`. A canonical `https://sqlite.org/wal.html` map returned one event. |
| Saved-map timestamp/parent probe | `validSavedMap` returned true for event time `-1`, `0`, `8640000000000000`, and `now + 0.5`; `normalizeStoredMap` preserved them. `readDay` rejected the invalid times and rounded the fractional time. A self-parent `linkParentId: "v0"` passed `validSavedMap` but `normalizeStoredMap` removed it on reload. |
| Retention ordering probe | With 2,000 fresh events followed by one oldest event, `retain` dropped `new0` and kept `oldest-at-end` (count 2,000). |
| Fake-Chrome worker probe | Simulated `chrome.tabs.onUpdated` with mocked storage, session, tabs, alarms, and messages. Results are in findings 5 and 6 below. |
| Static source review | Read `projects-capture.mjs`, `store.mjs`, `background.js`, `popup.js/html`, `welcome.js/html`, `projects.mjs/html`, `manifest.json`, and `eval/extension.mjs`; checked shared map-model/core contracts where the extension depends on them. |

## Findings

### 1. [Medium, privacy] Stored basic capture events are never revalidated against current privacy rules

`redactRichEvents` at `apps/extension/store.mjs:102` only sends events through `redactResearch` when `search` or `wasRich` is true; every ordinary basic event is pushed unchanged (`out.push(event); continue`). `pruneEvents` at `:159` therefore keeps basic events even when the current privacy rules block their host or path. `snapshotEvents` at `:213` filters excluded hosts and retention, but does not validate addresses, so `projects:status` and `projects:snapshot` still count and return them.

Probe: a stored basic event with `reopenUrl: 'https://pay.google.com/gp/w/home'` remained in `pruneEvents`, `snapshotEvents`, `projects:status` count, and `projects:snapshot` (count 1) with rich capture on or off. `captureVisit` now blocks that host, but older visits saved before the rule existed stay in storage until they expire or the user excludes the site or deletes all visits.

Impact: after a privacy rule is tightened, previously captured sensitive visits remain in the raw capture store, the Projects saved-site list, status counts, and maps built from saved visits. This contradicts the privacy promise that payments and private services are always skipped. It is a migration/residual-data gap, not a new-capture leak.

Recommendation: revalidate all stored event addresses in `pruneEvents`/`snapshotEvents` and during maintenance against the current `sanitizeProjectUrl`/`researchAddress` contract, dropping or redacting rows that are no longer allowed. Keep saved maps and backups unchanged as documented. Add a regression with a legacy basic event for a now-blocked host and for an unsafe encoding.

### 2. [Medium, privacy] Private Google service host list is still incomplete

`privateProvider` at `apps/extension/projects-capture.mjs:6` lists several Google account services, but it still omits common private Google products. Deeper routes bypass the generic Google-root redaction and are saved in both basic and rich mode:

- `https://classroom.google.com/c/abc123` -> captured; `withheldRule` says `address`
- `https://hangouts.google.com/webchat/start` -> captured
- `https://script.google.com/home/projects/123` -> captured
- `https://console.firebase.google.com/project/demo/overview` -> captured
- `https://timeline.google.com/maps/timeline` -> captured
- `https://groups.google.com/g/team-notes` and `https://sites.google.com/view/team` -> captured

The Google root path is redacted, which hides these omissions at `/`; the inner routes are where private class, chat, script project, Firebase project, location timeline, or group/site data appears. `withheldRule` at `:301` also reports `address` rather than `account` for these hosts.

Impact: private Google product URLs and titles are saved locally and can appear in maps and backups. `classroom`, `hangouts`, `script`, Firebase console, and Timeline are clear private-service examples; Groups and Sites require care because some content is public.

Recommendation: add the remaining private Google hosts to one provider list (or a shared provider/route policy), including `classroom.google.com`, `hangouts.google.com`, `script.google.com`, `console.firebase.google.com`, and `timeline.google.com`, and review Groups/Sites routes. Add allow/block probes for root and deep routes and align `withheldRule` classification.

### 3. [Medium, privacy] Profile and messaging route coverage has bypasses and common gaps

`privateRouteBlocked` at `apps/extension/projects-capture.mjs:54` only checks `u`, `members?`, and `people` routes, and allows the next segment when `articleSlug(next, ...)` passes. `privatePath` at `:7` has `messages?` but not `messaging`. Probes:

- `https://example.com/u/jane-doe-software-engineer-portfolio` -> captured; the five-part profile slug passes `articleSlug` without any article grammar word.
- `https://example.com/members/john-doe-product-designer-portfolio` -> captured; same bypass.
- `https://www.linkedin.com/in/jane-doe` -> captured; `/in/` is not a recognized profile route.
- `https://www.linkedin.com/messaging/` and `https://www.linkedin.com/messaging/thread/123` -> captured; `messaging` is not matched by the `messages?` path rule.

Impact: profile pages and LinkedIn private-message URLs are saved despite Projects copy saying profiles and private messages are always skipped. Profile slugs with enough hyphen-separated words evade the route guard.

Recommendation: require an explicit public-article signal (for example a grammar/how-to term or public content ancestor) before exempting `/u`, `/members`, or `/people` slugs. Add common profile routes such as LinkedIn `/in/` and messaging routes (`messaging`), preferably through provider/route rules rather than adding isolated words. Add regressions for both allowed public how-to articles and blocked profile/message URLs.

### 4. [Medium, usability] Common public documentation pages are blocked as account paths

`docPublicTerm` at `apps/extension/projects-capture.mjs:36` allows only chat, conversation, message, assistant, thread, settings, and user terms when a docs context is established. `credential` at `:23` and `privateAddressPath` at `:69` still block common documentation topics such as authentication, auth, OAuth, accounts, and profiles. Probes:

- `https://developer.mozilla.org/en-US/docs/Web/HTTP/Authentication` -> blocked (`account`)
- `https://docs.djangoproject.com/en/5.0/topics/auth/` and `.../auth/default/` -> blocked (`account`)
- `https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/about-authentication-to-github` -> blocked (`account`)
- `https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps` -> blocked (`account`)
- `https://docs.example.org/reference/profiles/guide`, `.../accounts/guide`, `.../auth/guide`, `.../authentication/guide`, and `.../guide/oauth.html` -> blocked (`account`)
- `https://docs.python.org/3/library/authentication.html` -> blocked (`account`)
- Existing docs exemptions (`chat.html`, `settings.html`, `users.html`, readthedocs) still pass.

Impact: developers lose core reference pages about authentication, OAuth, accounts, and profiles in both basic and rich capture, even on known documentation hosts. The privacy filter is conservatively correct for live credential forms but treats public documentation headings the same way.

Recommendation: expand the docs-context public vocabulary for authentication/auth/OAuth/account/profile topics, while keeping credential actions (`login`, `signin`, `password`, `reset`, `token`, `secret`, `settings/token`) blocked even in docs. Add allow/block pairs for MDN, Django, GitHub, and generic docs hosts.

### 5. [Medium, data loss] Pages that resolve from an interstitial title are never captured

Fake-Chrome worker probe using the real `background.js`:

- Case 1: `onUpdated(1, { url: 'https://sqlite.org/wal.html', title: 'Just a moment...' })` produced 0 events and session state `{ eventId: null, url: null }`. A later `onUpdated(1, { title: 'Write-Ahead Logging' })` still produced 0 events.
- Case 2: `onUpdated(2, { url: 'https://sqlite.org/isolation.html' })` saved one event with slug title `isolation`. A later challenge title `Just a moment...` removed the event and set `eventId: null` while keeping the URL. A final safe title `Isolation In SQLite` left 0 events.

Source: `recordUrl` stores a tombstone with `url: null` when `captureVisit` skips an interstitial (`background.js:167`), and `recordTitle` returns immediately when `entry.eventId` is null (`:184`). `updateTitle` removes the event and `recordTitle` clears `eventId` (`:185-192`) when a challenge title arrives late. There is no path to recapture the page when the challenge resolves on the same URL.

Impact: a common Cloudflare/verification flow loses the page visit permanently until the user navigates to a different URL. This is a realistic data-loss bug, not just a display edge.

Recommendation: keep a safe pending-capture record for a public URL that was skipped or removed for an interstitial title, and re-run `captureVisit` when a later non-interstitial safe title arrives for the same tab and URL. Do not keep private or blocked URLs in session state. Add fake-worker regressions for both case 1 and case 2.

### 6. [Low-Medium, robustness] A late title can overwrite the title of a different page

In the same fake-worker probe, three events were sent for tab 3:

1. `{ url: 'https://sqlite.org/a.html' }` -> saved `a` with slug title `a`.
2. `{ url: 'https://sqlite.org/b.html' }` -> saved a second event with slug title `b`.
3. `{ title: 'Title from A page' }` -> the stored `b.html` event title became `Title from A page`.

`chrome.tabs.onUpdated` at `background.js:222` receives the `tab` object but only uses `openerTabId`. `recordTitle` at `:178-185` applies the title to whatever `tabs[tabId].eventId` currently points to, without checking the tab's current URL or navigation sequence.

Impact: title-driven labels, grouping, and search can be attached to the wrong saved page when title updates race with navigation or tab events arrive for an older document. Browser event ordering may reduce how often this happens, but the handler does not reject a mismatched title.

Recommendation: compare the event's current address with the tab URL/entry URL or track a navigation token before applying a late title; ignore title updates that do not match the recorded page. Add a fake-worker regression for a stale title after navigation.

### 7. [Medium, data integrity / privacy] Saved-map validation accepts event URLs that `readDay` and backup restore reject

`validSavedMap` uses `isHttpsUrl` at `apps/extension/store.mjs:244`. That helper only checks `https:` and `u.href === value`. `apps/day/map-model.mjs:11` uses the same loose helper. It does not reject credentials, malformed percent encodings, encoded unsafe characters, or hosts that the capture/read path blocks. `packages/core/day.mjs:21` filters rows with the strict capture policy and canonical HTTPS checks, and `canonicalPageAddress` at `:218` uses `researchAddress` plus `sanitizeProjectUrl`.

Probe results: maps whose only event used `https://user:pass@sqlite.org/wal.html`, `https://user@sqlite.org/wal.html`, `https://sqlite.org/%zz`, `https://sqlite.org/a%00b`, `https://sqlite.org/a%2Fb`, or `https://pay.google.com/gp/w/home` all returned `validSavedMap: true` and normalized successfully. `readDay` threw `No eligible pages. Check for HTTPS addresses and visit times...` for every one of them. The canonical `https://sqlite.org/wal.html` control passed with one event.

Impact: `day:save` and browser normalization can persist maps that cannot be backed up and restored; backup import drops or rejects those rows. Embedded credentials can also be stored in saved map URLs and source pairs, and private URLs pass the "backup-restorable" validator. Normal UI maps come from `readDay`, so this affects legacy/external/storage-repaired maps more than fresh captures, but the validator contract is false.

Recommendation: use one shared canonical-page URL check in `store.mjs` and `map-model.mjs` that matches the core contract (HTTPS, canonical href, no credentials, accepted by `researchAddress`/`sanitizeProjectUrl`, and length limit). Reject or normalize unsafe rows before save and add tests for credentials, malformed percent escapes, encoded separators/control characters, and private hosts.

### 8. [Low-Medium, data integrity] Saved-map timestamp and parent validation still differ from reload/restore

`validSavedMap` at `apps/extension/store.mjs:261` accepts any finite event time. Probes returned true for `time: -1`, `0`, `8640000000000000`, and a fractional timestamp; `normalizeStoredMap` (`apps/day/map-model.mjs:106`) preserved them. `readDay` rejects times at or outside its valid range (`packages/core/day.mjs:21,232`) and rounds fractional times. Also, a self-parent `linkParentId: 'v0'` passed `validSavedMap` (`store.mjs:283` only checks that the ID exists), while `normalizeStoredMap` removes self-parent links at `apps/day/map-model.mjs:154`.

Impact: a map accepted by `day:save` can fail or change during backup restore, and reloading a saved map can silently remove a self-parent link or round a time. Normal UI maps use valid rounded times, so this is a residual contract gap for legacy or externally supplied maps.

Recommendation: validate `Number.isInteger(time) && time > 0 && time < 8640000000000000`, reject self-parent links in `validSavedMap`, and align `normalizeStoredMap` or document whether it should repair them. Add contract tests comparing `validSavedMap`, normalization, backup export, and restore.

### 9. [Low-Medium, usability] Opening a page can activate a Thread tab in another window without focusing that window

`openPage` is duplicated in `apps/extension/popup.js:13-28` and `apps/web/projects.mjs:25-40`. It calls `chrome.tabs.query({})` across all windows, finds the first matching Thread tab, and calls `chrome.tabs.update(existing.id, { active: true, ... })`. In Chrome, `tabs.update({active: true})` activates a tab in its window but does not focus that window; `windows.update({focused: true})` is separate.

Impact: if Thread is already open in a different Chrome window, clicking "Map saved visits", "Open map", or "Continue" in the popup can close the popup while the current window stays in front. The user sees no visible change and may think the action failed. This is source/API evidence; real Chrome window behavior was not executed.

Recommendation: prefer a matching tab in the current window, and after activating an existing tab in another window, update its window with `focused: true`. Share one `openPage` helper between popup and Projects and add a browser or mocked-window regression.

### 10. [Low, retention] `retain` assumes stored arrays are already sorted by time

`retain` at `apps/extension/projects-capture.mjs:285` selects fresh visits with `.filter(...).slice(-EVENT_LIMIT)`. It does not sort by time first. Normal capture writes are sorted by `addVisitResult`, but `pruneEvents` and `maintenance` can call `retain` on legacy or malformed storage arrays. Probe: with 2,000 fresh events followed by one oldest event, `retain(events, now, 90)` kept `oldest-at-end` and dropped `new0`, leaving 2,000 events.

Impact: if stored order is ever unsorted, the 2,000-visit cap drops a newer visit rather than the oldest untouched visit. This is a robustness edge, not a normal capture-path failure.

Recommendation: sort fresh candidates by time before applying the cap, or select the newest 2,000 with a stable sort; add a regression with unsorted input and protected events.

### 11. [Low, accessibility / usability] Projects errors and validation feedback are weaker than popup and welcome

- `apps/web/projects.html:19` gives `#notice` `role="status"` and `aria-live="polite"`; `showLoadError` at `apps/web/projects.mjs:103-110` uses it for load failures, while popup and welcome use `role="alert"` for actionable errors.
- `toast()` at `apps/web/projects.mjs:17-23` only toggles an `error` class; the toast element at `projects.html:82` stays `role="status" aria-live="polite"` for errors.
- `#addHostForm` at `apps/web/projects.mjs:175-184` returns silently for an empty input, and a rejected host shows a toast without marking `#addHost` invalid or moving focus to it. The welcome page marks rejected entries with `aria-invalid`.

Impact: screen-reader users may hear Projects failures late, and users who submit an empty or invalid site may not get a clear field-level cue. The controls still work with a mouse.

Recommendation: use assertive alert semantics for actionable errors (mirroring popup/welcome), set `aria-invalid` and focus on invalid site input, and give empty submits a short validation message. Add page-level DOM tests once a harness exists.

## Verified clean areas

- The current manifest keeps a narrow boundary: permissions `storage`, `tabs`, `alarms`; optional `history`; no host permissions or content scripts; self-only CSP; self-only `web_accessible_resources` absent. The manifest policy check passes.
- Current listed private Google services (`pay`, `myactivity`, `takeout`, `passwords`, `one`, `keep`, `tasks`, `meet`, `messages`, `wallet`, `security`) are blocked in basic and rich mode. Root Google pages stay redacted.
- Existing docs exemptions work for `.html`, readthedocs, `settings`, `users`, and chat-style docs segments; credential docs paths (`login.html`, `settings/token`, `password-reset`) stay blocked. Public long-form health and how-to articles in tests remain allowed; short `/health/...` paths are conservatively blocked.
- AI assistant hosts, webmail/account hosts, bank/console routes, `/u|members|people` ordinary handles, encoded separators/control characters, unknown query parameters, fragments, and raw Google search queries are blocked or redacted as tested. Tracking parameters are stripped; YouTube video identity and safe `page`/`p` parameters work.
- Rich capture off removes stored rich searches, sections, and variants; failed rich rows keep safe semantics without leaking query text. `captureVisit` sanitizes titles, rejects unsafe late titles, and keeps query search titles stable.
- Malformed stored maps, steps, groups, null events, and non-array data are tolerated by `mapSummary`, `openSteps`, status, snapshot, and badge code. Worker storage read/write failures return friendly messages and keep a persistent warning; successful writes or explicit dismiss clear it.
- Background capture is serialized through one queue; paused/skipped pages break the tab trail; opener links only attach to first navigation; title writes clear pending warning state on success. Startup, alarm, and badge paths are guarded and callback-compatible.
- Popup and welcome use alert roles for errors, keep the dismiss control for failed capture toggles, disable onboarding actions until settings load, mirror stored rich/day settings, validate host entries before saving, and guard stale async loads. Existing-tab hash navigation clears/replaces the target URL so `#captured` and `#sample` work.
- Projects refreshes history-permission access, preserves saved data during confirmation, clears capture errors explicitly, reports rejected/over-limit host lists from settings messages, and keeps saved maps separate from captured visits.

## Architectural weaknesses and missed opportunities

- **The privacy policy is a large regex and route heuristic module with no shared core location.** `projects-capture.mjs` is imported upward by `packages/core/day.mjs` and `map-file.mjs`; the extension and core must agree on URL acceptance, yet the saved-map validators in `store.mjs` and `map-model.mjs` use a looser URL check (finding 7). Moving capture/URL helpers into `packages/core` (already noted as a future architecture task) and sharing one canonical URL validator would remove drift.
- **Provider rules need a table, not only path regexes.** Findings 2 and 3 are both omissions from hand-maintained host/path lists. A data table of provider blocks and route patterns, with allow/block fixture rows, would make reviews and tests easier.
- **`openPage` and `esc` are duplicated in popup and Projects.** The shared `openPage` bug (finding 9) exists twice; one shared module would fix both and reduce drift.
- **No browser/DOM test harness exists for popup, welcome, or Projects.** `eval/extension.mjs` is substantial for pure logic, source-string checks, and a fake-Chrome worker, but it cannot catch actual DOM focus, dialog, window-focus, popup timing, or permission UI issues. A small browser smoke test would cover these.
- **No per-visit privacy control.** Projects can exclude a whole site or delete all saved visits, but users cannot inspect and delete or redact one captured visit. This remains a meaningful privacy-control gap for a local history product.
- **No visible near-cap warning.** Welcome, Projects, and README disclose the 2,000-visit cap, but the popup count only says "Kept for N days" and does not warn when older untouched visits are dropping. A one-line cap note or count could set expectations.
- **No migration scrub for tightened rules.** Finding 1 shows that new capture rules do not automatically clean older basic events. A versioned privacy-policy revision marker and maintenance scrub would make future rule changes safe for existing users.

## Unverified and limits

- No real Chrome or Chromium was available. Real service-worker lifecycle, event ordering between `tabs.onUpdated` URL/title callbacks, alarms, `chrome.storage` quota/session behavior, `tabs.update`/window focus behavior, popup/welcome/Projects rendering and focus, permission prompts, and Chrome history permission removal were not executed. Fake-Chrome probes model logic only; findings 5 and 6 are reproduced with a fake worker, while finding 9 rests on source/API behavior.
- Popup, welcome, and Projects DOM behavior and accessibility were not rendered or tested in a browser.
- I did not run `npm test`, `scripts/package-extension.mjs`, `eval/release.mjs`, or `eval/perf.mjs`; shared release gates belong to another verifier.
- Node 20 and GitHub Actions were not run locally. Local checks used Node v24.22.1 and npm 11.19.1.
