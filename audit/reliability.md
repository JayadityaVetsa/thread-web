# Thread Reliability, Persistence, Performance, and Privacy Audit

**Method:** Read-only source audit plus Node probes run from `/tmp` on the current workspace. No product code was changed. No browser was available, so Chrome extension APIs, IndexedDB, localStorage, and real UI rendering were not exercised.

## Tests Run

| Command / probe | Result |
|---|---|
| `node scripts/check.mjs` | Pass: 72 files |
| `node eval/extension.mjs` | Pass: `extension checks passed` |
| `node eval/runner.mjs` | **Exit 1: 121 total, 21 failed** |
| `node eval/runner-heldout.mjs` | Exit 0: 25 total, 0 failed |
| `npm test` | **Exit 1** (stops at `eval/runner.mjs`) |
| `node eval/perf.mjs` | N=50 8ms readDay / 66ms analyzeDay; N=100 4/38ms; N=500 13/191ms; N=1000 8/490ms |
| Custom perf probe | N=1500: 1235ms; N=2000: 2167ms |
| Custom round-trip probe | 3-event map analyzed, exported, re-imported, restored |
| Custom malformed-map probes | null position, null event, colon group ID, empty groups, future version |
| Custom store probes | `day:save` validation, late-title cleaning, duplicate IDs, `readDay` interstitial event |

Searches for network APIs found no analytics, telemetry, WebSocket, XHR, or remote `fetch`. The only `fetch` is the relative local model load at `packages/core/embeddings.mjs:49`.

## Verified Defects

### 1. [High] Import preview crashes on interstitial-titled visits
`packages/core/day.mjs:25-30` turns a row whose title is an interstitial ("Just a moment...", "Access denied", "Page not found") into an event with `failed: true` and `reopenUrl: null`. The review UI then calls `new URL(e.reopenUrl).host` without a guard at `apps/day/day.mjs:170` and `:178` (and `:474` for list items).

Probe: `readDay([{url:'https://example.org/a', title:'Just a moment...', time:...}])` returns `reopenUrl: null`; `new URL(null).host` throws `Invalid URL`. In the app, `preview()` calls `filterVisits()` immediately, so importing a history file with one challenge-titled row fails with "Could not open this day: Invalid URL" instead of skipping or showing that row.

### 2. [High] Extension save failure can discard unsaved edits and corrupt revision state
In `apps/day/day.mjs:69-73`, `save()` replaces `revision` with a new UUID before the asynchronous `day:save` round-trip. Any `{ok:false}` response — stale conflict, invalid map, or `chrome.storage.local.set` quota/write failure — calls `location.reload()` with the message "Your source data changed. Reloading the saved map." That loses edits made outside an open dialog. A rejected `sendMessage` leaves the local `revision` ahead of the stored revision; later saves then send a mismatched `expected` and can trigger the same reload.

The background message path returns storage errors as `{ok:false}` (`apps/extension/background.js:181-207`), and `day:save` only checks that `events` and `groups` are arrays (`apps/extension/store.mjs:214-225`). Store probes showed `day:save` accepts `groups: [null]` and a 3,000-event map (about 230 KB of test JSON) with `ok: true`. There is no map schema validation or byte limit before writing to `chrome.storage.local`, where the default quota is finite.

### 3. [High] "Download complete map" does not restore most group intelligence
`mapFile()` exports groups raw (`packages/core/map-file.mjs:24-29`), but `restoreMap()` rebuilds every group with only `id`, `title`, and `ids` (`packages/core/map-file.mjs:46-57`), plus `goal`/`sources`/`facts` only when `goal` is truthy. It drops `kind`, `reason`, `days`, `sections`, `recap`, `nextQuestion`, `titleOverride`, `options`, and other fields. A richer merge-created group also loses facts when `goal` is absent.

Exported events drop every field except `id`, `url`, `title`, `time`, `linkParentId`, `sameTabParentId`, and `description` (`map-file.mjs:26-27`), losing `query`, `rich`, `exactKind`, `headings`, `searchHint`, `activeMs`, `switches`, `captureId`, and similar metadata. The probe confirmed exported events have no `query`/`pageTitle` keys and the restored group has only `id`, `title`, `ids` even though the analyzed group had `kind`, `reason`, `sections`, and `recap`. The UI calls this action "Download complete map" (`apps/day/day.mjs:855-859`).

### 4. [High, privacy] Late title update bypasses `cleanText`
`store.updateTitle()` uses `cleanText(rawTitle, 180)` and returns the list unchanged when cleaning yields an empty string (`apps/extension/store.mjs:100-111`). `background.js:122-129` then has a second fallback path that uses only `String(title).trim().slice(0, 180)`, with no `cleanText` call.

Probe counterexample: a stored slug event `{pageTitle:'wal', title:'wal', reopenUrl:'https://sqlite.org/wal.html'}` and raw title `"Contact user@example.com — verification code"`. `cleanText(rawTitle)` returns `""`, `updateTitle` leaves `pageTitle:'wal'`, and the fallback condition evaluates true, so `recordTitle` would store the raw title containing an email address and verification text. The function does not import `cleanText` (`apps/extension/background.js:3-9`).

### 5. [Medium] Extension retention ignores user-kept pages
The retention helper documents that "Visits someone named, noted, moved or decided on stay until they delete them" and accepts a `keep` set (`apps/extension/projects-capture.mjs:157-175`), and exports `keptIds()` for that purpose (`:160-164`). Grep shows `keptIds` has no caller anywhere. `store.addVisit()` and `store.pruneEvents()` always call `retain(...)` without a fourth argument (`apps/extension/store.mjs:89-96`, `:114-117`). So captured visits older than the retention window or over the 2,000-event limit are dropped from raw capture storage even when the user renamed, moved, or noted them in the map. The saved map itself is separate, but later "Use saved visits" remapping cannot recover those visits.

### 6. [Medium] Background capture write failures are silently swallowed
`serial` ends every queued task with `.catch(() => {})` (`apps/extension/background.js:11`). `recordUrl()` calls `await write({events})` and then updates tab state (`:102-105`) with no error reporting. If `chrome.storage.local.set` rejects (quota, extension storage disabled, shutdown), the event is lost and the tab state is not updated, while no UI message or log is produced. The message handler path does catch and return errors, so only the automatic tab-capture path is silent.

### 7. [Medium] Malformed backup files throw raw TypeErrors
`restoreMap()` calls `remember(e.id, 'v'+i)` without checking that each event is an object (`packages/core/map-file.mjs:43`), so a `null` event throws `TypeError: Cannot read properties of null (reading 'id')`. Position handling destructures every entry as `{x,y}` (`:71`), so `positions: {someId: null}` throws `TypeError: Cannot read properties of null (reading 'x')`. Both bypass the intended friendly `invalid()` error at `:34`. Other malformed cases (colon group ID, empty groups, future version) do produce the friendly error.

### 8. [Medium] Duplicate source IDs create self-linked parent references on import
`readDay()` stores `ids.set(row.id, id)` for each row (`packages/core/day.mjs:27`) and resolves parent IDs only after the loop (`:32`). With two rows sharing `id: 'dup'` and the second row having `linkParentId: 'dup'`, the probe produced `{id:'v1', linkParentId:'v1'}` — the event becomes its own parent. Browser exports normally have unique IDs, but third-party/merged JSON can create cycles or mislinked trails.

### 9. [Medium] The declared test entrypoint is red and misses most reliability paths
`package.json:10` runs `eval/runner.mjs && eval/runner-heldout.mjs && eval/extension.mjs`. `node eval/runner.mjs` exits 1 with 21/121 failures, so `npm test` exits 1 before reaching later checks. No eval or script test references `map-file.mjs`, `apps/day/library.mjs`, `apps/day/history.mjs`, `background.js`, or `scripts/serve.mjs` (grep returned no matches). `eval/perf.mjs` has no threshold or assertion, and `scripts/check.mjs` only checks JS/MJS syntax and top-level JSON parsing (`scripts/check.mjs:20-28`); it skips `models` and `eval/*.json` and does not verify icons, HTML, CSS, or manifest asset references.

## Reliability / Data Risks

- **IndexedDB failures are permanent per page load.** `apps/day/library.mjs:5` caches the `indexedDB.open` promise with `database ??= ...`. If opening fails once (private mode, blocked storage), the rejected promise is cached forever; later retries fail until reload. It has no `request.onerror`, `tx.onerror`, or version-migration handling, and no automated tests.
- **Cross-tab protection reloads without a draft dialog.** `outdated()` (`apps/day/day.mjs:47-55`) reloads immediately if no dialog text field is open. A user who moved a page, merged themes, or renamed a map in tab A while tab B saves can lose that change with only a toast/reload. The app also checks localStorage equality before writing (`:58-61`) but localStorage has no compare-and-swap, so simultaneous writes can overwrite each other.
- **No map schema versioning/migration.** `restoreMap()` accepts only `format:'thread-map'` and `version:1`; future versions fail with the generic "complete version 1 backup" error. Any future fix to preserve group metadata needs a version bump and migration for existing backups.
- **Preview server has no file deny-list.** `scripts/serve.mjs` serves any readable file under the repo root, including `.git` and development docs, when run with the preview server. It is a local preview tool, but should not be exposed publicly as-is.
- **`scripts/check.mjs` path portability.** `const root = new URL('..', import.meta.url).pathname` (`scripts/check.mjs:7`) yields a leading-slash path such as `/C:/...` on Windows, which is not a valid directory path for `readdirSync`; other scripts use `fileURLToPath`.
- **Potential stale-title race.** `chrome.tabs.onUpdated` events are serialized (`background.js:160-170`), but a late `title` event for the previous page can arrive after queueing the next URL navigation; `recordTitle()` looks up the current tab state, not the URL that produced the title.

## Privacy / Security Findings

- **No analytics or remote network calls found.** Static grep across shipped JS/MJS/HTML found only the relative local model `fetch` (`packages/core/embeddings.mjs:49`), IndexedDB (`apps/day/library.mjs:5`), localStorage, and `chrome.storage`. No host permissions or external connections are declared; the only optional permission is `history` (`manifest.json:12-14`), requested and removed one-shot in `apps/day/history.mjs:6-10` and `:21-23`.
- **Extension CSP is looser than the web app CSP.** `index.html:6` sets `default-src 'none'; ... connect-src 'self'`, but `manifest.json:32-34` sets only `script-src 'self'; object-src 'self'`. Chrome extension pages therefore do not restrict `connect-src` at the CSP layer. Current code makes no remote calls, but adding `connect-src 'self'` (and a default-src) would enforce the privacy claim in the browser.
- **Broad `tabs` permission needs clear disclosure.** `manifest.json:7-10` grants `storage`, `tabs`, `alarms`. `tabs` exposes URL/title of all tabs to the extension; this is used for capture (`background.js:160-167`), but the welcome copy only explains the optional history read (`apps/extension/welcome.html:20`). A Chrome Web Store listing/privacy explanation should cover it.
- **Late-title cleaning bypass (finding 4)** is the clearest privacy defect: it can store an email address or verification wording from a page title after the normal cleaner rejected it.
- **Excluding `www.example.com` does not exclude the bare domain or other subdomains.** `excluded()` matches exact host or `*.host` (`apps/extension/projects-capture.mjs`), and the host normalization test expects `https://www.Example.com/foo` to become `www.example.com` (`eval/extension.mjs:62`). Users who paste a `www.` URL may expect the whole site to be blocked.

## Performance / Packaging

- **Analysis scales quadratically in the current worst case.** `eval/perf.mjs` grew from 191 ms at N=500 to 490 ms at N=1000; a separate probe took 1235 ms at N=1500 and 2167 ms at N=2000. The probe rows all share a small token set, which exercises the pairwise research evidence loop in `packages/core/research.mjs`. Analysis runs in a Worker (`apps/day/analysis.mjs`), so the main thread stays responsive during compute, but the full 2-second parse for a 2,000-visit map has no progress detail or timeout, and there is no performance assertion in CI.
- **No install/packaging documentation.** There is no `README.md`; only internal sprint docs (`EVAL-AUDIT.md`, `V2-QUALITY-AUDIT.md`, `OVERNIGHT-STATUS.md`, etc.). A new user has no documented steps to load the unpacked extension, run the web app, or build a Chrome Web Store archive.
- **Unpacked extension root includes development files.** Loading the repo root as an extension includes `eval/`, `audit/`/docs, `scripts/`, and 7.8 MB of model assets (`models/potion/weights.i8` is 7.68 MB). The model has a `LICENSE`, and 16/32/48/128 icons exist with valid manifest paths, but there is no packaging script to ship only runtime files. `scripts/check.mjs` counts 72 files and ignores `models`, so it does not verify model presence/integrity.
- **Test environment gap.** `eval/extension.mjs` covers pure store/capture logic only. No test loads the service worker, popup, welcome page, Projects page, IndexedDB library, one-shot history permission flow, or Chrome import review UI.

## Missed Opportunities

1. Add round-trip property tests for `mapFile`/`restoreMap` and fuzz tests for malformed JSON, missing URLs, duplicate IDs, oversized maps, and storage quota failures.
2. Add a small browser smoke test (Chrome or Playwright) for the extension service worker, popup, IndexedDB library, and import preview flow.
3. Add a schema/version layer for saved maps and backups so new fields (recap, questions, sections, notes, metadata) survive export/import.
4. Add CI that runs `check.mjs`, the Node extension checks, focused unit tests, and a documented pass/fail gate for the eval suite; do not leave `npm test` red.
5. Add a packaging script that zips only the manifest, extension pages, model assets, and icons, with a short README for loading the extension.

## Top 3 Recommended Fixes

1. **Harden extension save and capture storage.** Validate map shape and size in `day:save`, distinguish conflict from storage/invalid errors, update `revision` only after acknowledgement, never reload on save failure, preserve the user's draft/export path, and surface silent background write failures. Add tests for quota, conflict, malformed map, and retry.
2. **Fix import crash and failed-row handling.** Make `preview()`, `renderVisits()`, list items, links, and analysis tolerate `reopenUrl: null`/`failed` events (show a skipped/failed label, or skip them before `new URL`). Add a `readDay` + preview regression test with interstitial titles.
3. **Protect data at rest and export.** Fix the late-title `cleanText` bypass, preserve group metadata and event metadata in backup/restore (with versioning), validate malformed entries with friendly errors, and pass the `keptIds` keep-set into extension retention so user-corrected visits do not expire.
