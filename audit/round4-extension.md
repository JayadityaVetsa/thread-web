# Thread Round 4 Extension Audit

Scope: HEAD `e120542` on branch `freebuff/53da34a7453332e17f8f4e82`. This is a fresh, read-only audit of the Chrome extension and its pages: `apps/extension/*`, `apps/web/projects.*`, `manifest.json`, and `eval/extension.mjs`. I did not edit product or test files. The only repository file written is this report. Node is v24.22.1 and npm is 11.19.1. No Chromium or Chrome binary is installed. Per the assignment, I did not run `npm test`, `scripts/package-extension.mjs`, or `eval/release.mjs`.

## Checks and probes run

| Check | Observed result |
| --- | --- |
| `node eval/extension.mjs` | Exit 0; `extension checks passed`; no failing checks. |
| Static HTML/JS ID and asset scan | No missing referenced element IDs or local assets in `popup.html`/`popup.js`, `welcome.html`/`welcome.js`, or `projects.html`/`projects.mjs`. |
| In-memory fake Chrome worker probe | Imported `background.js` with mocked `storage.local`, `storage.session`, `tabs`, `alarms`, `runtime`, and `action`. Verified initial settings, first URL capture, opener link across `about:blank`, late title replacement, pause tombstones, status/settings messages, capture quota failure error flag, and error clearing after a later URL capture. |
| Quota-failure message probe | Simulated `storage.local.set` rejecting with `QUOTA_BYTES quota exceeded` during `projects:settings:set` and `projects:exclude`. |
| URL sanitizer probes | Exercised `sanitizeProjectUrl`, `researchAddress`, `privateAddressPath`, and `withheldRule` directly with profile, banking, console, docs, encoded-URL, and Unicode-URL cases. |
| Save validator probes | Exercised `validSavedMap` and `handleMessage({type:'day:save'})`, then compared with `normalizeStoredMap` and backup `restoreMap`. |

## Findings

### 1. [Medium, privacy] The docs exemption is broader than public docs and disagrees with rule classification

**Evidence**

- `isDocsContext` at `apps/extension/projects-capture.mjs:36-38` returns true when any path section contains a `docs` token, including the `-docs` pattern. `privateAddressPath` at `:39-44` then exempts chat-like segments (`chat`, `messages`, `threads`, `conversations`, `assistant`) whenever that flag is true. `sanitizeProjectUrl` at `:117` also skips the AI-assistant path check when `docContext` is true.
- Probe results (`sanitizeProjectUrl` basic, `researchAddress` rich, `withheldRule`):
  - `https://example.com/chat/docs/abc` -> basic and rich capture both allow `https://example.com/chat/docs/abc`; `withheldRule` returns `account`.
  - `https://example.com/messages/docs/abc` -> basic and rich capture allow it; `withheldRule` returns `account`.
  - `https://example.com/docs/chat/abc` -> allowed; `withheldRule` returns `account`.
  - `https://example.com/chat/docs/private-conversation` -> blocked because `private` is also a private path term.
  - `https://example.com/docs/../chat/abc` -> URL normalization resolves this to `/chat/abc`; blocked.
- Allowing a public documentation page such as `/docs/chat/...` is an intentional policy choice. The issue is that any `docs` token anywhere in the path, including `/chat/docs/...` and `/messages/docs/...`, exempts chat-like segments. The filter and `withheldRule` classify the same URL differently.

**Impact:** A chat or messaging route nested under a docs token on an ordinary host can be saved even though the UI says chat and messages are always skipped. The inconsistency also makes diagnostics and tests unreliable.

**Recommendation:** Restrict the chat-term exemption to documentation-style paths where the docs marker precedes the chat term (for example, a known docs host or `/docs/...` after the docs segment), not any path containing `docs` or `-docs`. Add tests for `/chat/docs/...`, `/messages/docs/...`, and `/docs/chat/...`, and make `withheldRule` use the same docs context.

### 2. [Medium, privacy] Common profile, bank, and console route aliases are accepted

**Evidence**

- `privatePath` at `apps/extension/projects-capture.mjs:7` blocks singular/plural words such as `profile`, `profiles`, `user`, `users`, `banking`, `accounts`, `dashboard`, and `admin`. `privateAddressPath` at `:39-44` only runs when that regex matches a path segment.
- Probe results for `sanitizeProjectUrl` (both basic and rich follow the same base result):
  - `/profile/alice`, `/profiles/alice`, `/user/alice`, `/users/alice` -> blocked.
  - `/u/alice`, `/members/alice`, `/people/alice` -> allowed (`https://example.com/u/alice`, and so on).
  - `/banking/transfer` -> blocked; `/bank/transfer` and `/bank/loan` -> allowed.
  - `/dashboard/secret` -> blocked; `/console/home` -> allowed.
- Other probes showed `/portal/docs/abc` and `/settings/docs/abc` blocked, so these are specific regex gaps rather than general docs behavior.

**Impact:** README and Projects copy at `README.md:71` and `apps/web/projects.html:58` say accounts, banking, and admin/intranet pages are always skipped. Common public profile routes and bank/console routes on ordinary hosts can be saved. Some `/u/` or `/members/` pages are public profiles, so adding terms must be balanced against public pages.

**Recommendation:** Add carefully scoped path rules for common profile route shapes (`/u/`, `/members/`, `/people/`), banking paths such as `/bank/`, and `/console/` on non-provider hosts, while keeping public article exceptions. Add allow/block probes for public profiles and documentation.

### 3. [Medium, usability/capture coverage] The path character allowlist rejects many common public research URLs

**Evidence**

- `sanitizeProjectUrl` at `apps/extension/projects-capture.mjs:122-123` decodes the pathname and then requires an exact ASCII-only match with `u.pathname === path`. Any percent-encoded character fails because the decoded path differs from `u.pathname`, and characters such as `@`, `:`, `,`, `'`, `;`, and non-ASCII letters are not in the allowlist.
- Probes both basic and rich capture:
  - `https://www.youtube.com/@veritasium` -> blocked (`null`); `https://www.youtube.com/@veritasium/videos` -> blocked.
  - `https://en.wikipedia.org/wiki/Caf%C3%A9` -> blocked; `https://en.wikipedia.org/wiki/M%C3%BCnchen` -> blocked.
  - `https://en.wikipedia.org/wiki/Don%27t_Repeat_Yourself` -> blocked.
  - `https://example.org/paper%20title` -> blocked.
  - `https://en.wikipedia.org/wiki/File:Example.jpg` -> blocked.
  - `https://example.org/~user/page` -> blocked because `users?` in `privatePath` matches `~user` as a path word.
  - `https://en.wikipedia.org/wiki/Python_(programming_language)` -> allowed.
- `researchAddress` calls `sanitizeProjectUrl` first (`:183`), so rich capture cannot recover these pages either.

**Impact:** Many legitimate public pages are silently skipped during extension capture, Chrome history import through the shared sanitizer, and pasted links. This especially affects Wikipedia, YouTube channel pages, and pages with spaces or Unicode. The user only sees a skipped count, not why.

**Recommendation:** Normalize or decode safe unreserved and Unicode characters without allowing encoded path separators or control characters. Keep rejecting encoded slashes, null bytes, overly long opaque tokens, and private path terms. Narrow the `users?` path rule so common academic `~user` paths are not treated as account screens. Add capture tests for these public URL shapes and private encoded-path attacks.

### 4. [Medium, data integrity] `validSavedMap` accepts maps that fail the workspace load or backup restore

**Evidence**

- `validSavedMap` at `apps/extension/store.mjs:241-313` checks top-level IDs, ownership, limits, links, steps, and positions. It does not check note IDs against event/group IDs, group IDs against event IDs, or the element shapes of `facts`, `sections`, `options`, and `recap` arrays.
- `handleMessage` accepts any map that passes this validator at `:407-416`.
- Probe results:
  - Note ID equals event ID (`events: [{id:'v0', ...}]`, `notes: [{id:'v0', title:'Note'}]`): `validSavedMap` returns `true`; `day:save` returns `ok: true`; `normalizeStoredMap` rejects on the next workspace load with `This saved map repeats an item id.` (check at `apps/day/map-model.mjs:95`).
  - Group ID equals event ID (`group: {id:'v0', ...}`): `validSavedMap` returns `true` and `day:save` returns `ok: true`, even though item lookup mixes group and event namespaces in the workspace.
  - Malformed nested metadata (`facts: [null]`, `sections: [null]`, `options: [null]`, `recap.found: [null]`, `recap.connections: [null]`): `validSavedMap` returns `true` and `day:save` returns `ok: true`; `restoreMap` rejects the resulting backup with `Invalid or incomplete Thread map. Open a complete Thread map backup.` (checks at `packages/core/map-file.mjs:53`, `:119-123`).
- Normal UI code generates UUID note IDs and valid nested arrays, so this is mainly a saved-map contract and recovery gap. It matters if old data, a future UI path, or a direct message writes one of these shapes.

**Recommendation:** Validate cross-type ID uniqueness and nested metadata element shapes in `validSavedMap`, matching `normalizeStoredMap` and `restoreMap`. Alternatively normalize and reject before writing so a saved map always reopens and restores.

### 5. [Medium, reliability/UX] Storage write failures in message handlers do not set the persistent capture error and expose raw browser errors

**Evidence**

- `serial` at `apps/extension/background.js:41-44` calls `noteCaptureError()` only when the queued task rejects.
- The message handler wraps its whole body in `try/catch` at `:239-270`, so `write(patch)` failures are caught inside the task and returned as `{ok:false, error: error.message}`. The task resolves, so `serial` never calls `noteCaptureError()`.
- Probe with `storage.local.set` rejecting `QUOTA_BYTES quota exceeded`:
  - `projects:settings:set` returned `{ok:false, error:'QUOTA_BYTES quota exceeded'}`; `status.value.captureError` remained `null`; session error key stayed undefined.
  - `projects:exclude` returned the same raw error; error flag stayed undefined.
  - For comparison, a capture write failure in `recordUrl` did set `chrome.storage.session['thread.capture.error']`, and `projects:status` surfaced `Thread could not save recent data. Browser storage may be full or unavailable.`
- `projects.mjs:148-150` and `popup.js:129-134` display `response.error` directly, so users can see the raw Chrome quota string. Popup has no persistent warning for these failures.

**Impact:** When storage is full or unavailable, changing settings or excluding a site fails with technical text and no persistent capture warning, even though the extension already has an error flag designed for storage failures. The user may not connect the failure to storage pressure.

**Recommendation:** Mark `noteCaptureError()` when a message-handler storage write fails, return a friendly storage message from the background, and keep the persistent warning behavior consistent with capture failures. Add a fake-Chrome test for message write failures.

### 6. [Low, reliability/UX] A successful late-title write does not clear a prior capture error

**Evidence**

- `recordUrl` clears the error after a successful event write at `apps/extension/background.js:173`.
- `recordTitle` at `:176-193` writes title changes and interstitial removals but never calls `clearCaptureError()`.
- Probe: after placing an error in session storage, a successful title update wrote the new title but left `thread.capture.error` set. A later URL capture cleared it.

**Impact:** After storage recovers, the warning can stay visible until the next URL capture, settings action, maintenance write, or explicit dismiss. A user who only reads or updates titles sees a stale warning.

**Recommendation:** Clear the error after any successful title write/removal, using the same condition as `recordUrl`, with a regression test.

### 7. [Low, architecture/performance] Every settings change rewrites the full events array even when events did not change

**Evidence**

- `handleMessage` for `projects:settings:set` always returns `effects.events` at `apps/extension/store.mjs:371-380`.
- The background handler copies any `effects.events` into the storage patch at `apps/extension/background.js:249-254`. Thus changing only retention days, pause, or rich capture reads and writes the whole events list.
- Probe: `projects:settings:set` with `{days: 30}` and one event returned `effects` keys `['events', 'removed']` with content identical to the input events.
- `eventsEqual` is already imported by `background.js` and used by maintenance, but not here.

**Impact:** Frequent settings toggles rewrite potentially large stored arrays, add storage write work and `storage.onChanged` traffic, and make settings changes depend on serializing the full capture list. It also widens the failure surface when storage is near quota.

**Recommendation:** Omit `effects.events` when redaction/filtering did not change the list, or compare with `eventsEqual` before adding `patch.events`. Keep writing only settings when events are unchanged.

## Passed checks and verified behavior

- `node eval/extension.mjs` passes: all existing privacy, retention, folding, redaction, map limits/ownership, message, popup/Projects static checks.
- Basic and rich capture block login, bank host, webmail, cloud console, AI assistant hosts, sensitive paths, protocol abuse, ports, IP hosts, and excluded hosts tested in `eval/extension.mjs`.
- Rich capture keeps safe YouTube video IDs, HN item IDs, and page parameters after redaction; rich-off removes search rows, sections, and variants while keeping failed rows.
- Fake-Chrome worker flow verified first URL capture, `about:blank` opener preservation, link parent assignment, late title replacement, pause tombstones, status/settings responses, and capture quota error clearing after a later capture.
- `projects.mjs` refreshes history-permission state, guards stale loads, and provides clear controls; static HTML/JS IDs and assets resolve.
- `projects:clear` clears captured events and tab trail while leaving the saved map intact; `projects:error:clear` clears the error flag.

## Not verified and limits

- No real Chrome or Chromium was available. Real service-worker startup/termination, event ordering, `chrome.storage.session` availability and quota, `chrome.storage.local` quota behavior, alarm scheduling, popup/welcome/Projects rendering, permission prompts/removal, and tab/window behavior were not executed. Fake-Chrome probes model the logic but not Chrome scheduling or storage internals.
- I did not run `npm test`, `scripts/package-extension.mjs`, or `eval/release.mjs` because another verifier owns those shared-dist gates.
- Line-ending check: `git diff --check` reports CRLF trailing-whitespace warnings for newly added lines in `apps/extension/projects-capture.mjs`; this is a repository hygiene issue, not a runtime failure.

## Missed opportunities and minor observations

- **No runtime background tests:** `eval/extension.mjs:31-43` tests `background.js` with string `includes` checks only. Adding the fake-Chrome harness used for this audit would have caught findings 5 and 6. Popup, welcome, and Projects scripts are also checked mostly by string presence.
- **Accessible names on Saved sites:** `apps/web/projects.mjs:65` creates a button named only `Exclude` for each site. A screen reader hears repeated identical names without the host. Use `aria-label="Exclude <host>"` or include the host in the accessible name.
- **Pending exclude timer race:** `renderSites` at `:52-66` resets `pendingExclude` but does not clear `pendingTimer`; a later `load()` followed by re-arming the same host can let the old timer reset the new confirmation state early.
- **Dead arbitrary page opener:** `projects:page:open` at `apps/extension/background.js:242-246` is unused by any repository page and accepts any extension-relative path. Remove it or allowlist known pages to reduce dead surface.
- **No per-visit privacy control:** Projects shows counts by site with host-level Exclude and a Delete all action, but no way to inspect or delete one saved visit. Host-level controls are simple, but users cannot remove one sensitive page without excluding the whole site or deleting all visits.
- **Copy precision:** README says tracking and unknown URL parameters are "removed"; basic capture actually skips/redacts pages that need unknown parameters (`README.md:65`, `projects-capture.mjs:138-143`). The Projects page says accounts/banking are always skipped, which does not match the aliases in finding 2.
