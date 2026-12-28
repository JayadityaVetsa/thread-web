# Thread Independent Verification

Scope: commits `41bbc34..8f77a85` on the current branch (`fad9092` extension, `f0d4a1e` core, `cb3cfd7` UI, `8f77a85` docs/scripts). Verified against the working tree at `8f77a85`. This verifier made no product edits and ran no git commit/push.

Environment limits: Node tests and a local server smoke test were run. No Chrome/Chromium is installed, so MV3 service worker lifecycle, `chrome.*` runtime calls, popup/welcome rendering, IndexedDB behavior, and the history permission gesture were not executed. A browser UI pass was not rerun by this verifier; UI findings below come from source review and targeted Node probes.

## Commands and observed results

| Command | Result |
| --- | --- |
| `node scripts/check.mjs` | Pass: `check passed: 46 modules, 2 JSON files, 7 manifest assets, model assets OK` |
| `node eval/extension.mjs` | Pass: `extension checks passed` |
| `node eval/core-regressions.mjs` | Pass: 6 checks (backup round-trip, malformed backup, duplicate ids, pivot reference/speed, merge metadata, Wikipedia joins) |
| `node eval/runner-heldout.mjs` | Pass: `heldout total 25 failed 0` |
| `node eval/runner.mjs` | Exit 1: total 121, failed 21 (100 pass). Same 121/21 baseline recorded before the fixes; no regression. |
| `npm run test:regression` | Exit 0 (14 scripts, including new `eval/core-regressions.mjs`) |
| `node eval/perf.mjs` | N=50 analyze 49ms, N=100 29ms, N=500 344ms, N=1000 743ms |
| `PORT=3210 node scripts/serve.mjs` + curl | `/`, `/index.html`, `/apps/day/day.mjs`, `/packages/core/day.mjs`, `/models/potion/vocab.json` => 200. `/README.md`, `/audit/ui.md`, `/eval/runner.mjs`, `/.git/config`, literal and encoded `..` traversal => 404. `POST /` => 405. Null byte => 400. |
| Ad-hoc Node probes | Google locale hosts accepted; lookalike hosts (`google.evil.example`, `google.xyz`, `google.top`, `google.zip`, `google.evil.com`, `google.com.evil.example`, `google.co.evil.example`) keep no query. Host normalization cases matched expectations. Backup with a failed row round-tripped twice; `relatedPages`/`insights` accepted the restored failed row. Rich-off purge dropped a stored search event and stripped rich fields while keeping a retained old page via the keep-set. |

## Audit findings status

### Extension audit (`audit/extension.md`)

- **#1 High, late title bypass:** Fixed. `recordTitle` only calls `updateTitle`; no raw slice fallback remains (`apps/extension/background.js:118-138`). Tests cover unsafe/URL-like late titles.
- **#2 High, sample deletes saved extension map:** Fixed. Demo saves go to `localStorage` and do not remove `thread.day.capture` (`apps/day/day.mjs:274-280`, `save()` at `:68-97`).
- **#3 Medium, folded duplicate ghost id:** Fixed. `addVisitResult` returns `eventId` of the folded stored event and the worker records it (`apps/extension/store.mjs:116-134`, `apps/extension/background.js:108-112`); test added.
- **#4 Medium, rich off leaves stored queries:** Fixed. `redactRichEvents` drops Google search events and strips rich fields when rich mode is off; applied on settings changes, capture, and maintenance (`apps/extension/store.mjs:91-114`, `:151-156`, `:257-303`). Test covers this.
- **#5 Medium, onboarding URL/path hosts silently dropped:** Fixed. `normalizeHost` accepts URLs, paths, `www.`, and wildcard prefix; onboarding rejects and reports invalid entries (`apps/extension/projects-capture.mjs:36-56`, `apps/extension/welcome.js:20-58`).
- **#6 Medium, Google country domains:** Fixed for common country patterns: e.g. `google.de`, `google.co.uk`, `google.com.br`, `google.co.jp`, `google.com.au`, `google.cat`, `google.gal` keep queries; lookalikes do not (`apps/extension/projects-capture.mjs:153`).
- **#7 Medium, `www.` exclusion mismatch:** Fixed. `exclusions`, `excluded`, and `addExcludedHost` normalize a leading `www.` (`apps/extension/projects-capture.mjs:57-76`, `apps/extension/store.mjs:35-42`).
- **#8 Low/Medium, host limit/validation:** Fixed. Exceeding 100 hosts returns a clear error; duplicates are idempotent after normalization; single-label and invalid hosts are rejected (`apps/extension/store.mjs:30-47`, `:276-290`).
- **#9 Medium, opener reused on later navigation:** Fixed. `linkParentId` uses the opener only when the tab has no tab-state entry (`apps/extension/background.js:96-111`).
- **#10 Low, pause does not break trail:** Fixed. Pausing/settings changes call `breakTabTrail`, and paused navigations write tombstones (`apps/extension/background.js:80-92`, `:226-231`).
- **Startup blank / history cleanup / popup dead end / Projects revert / off-screen toast / permission and save UX:** Addressed in `day.mjs` `boot()` (`:1036-1060`), `history.mjs:31-38`, `popup.js`, `welcome.js`, `projects.mjs`, and `projects.css`. Source review only; extension runtime not executed.

### Core audit (`audit/core.md`)

- **#1 High, backup metadata and interstitial rows:** Fixed. `mapFile` exports version 2 with group/research fields, failed markers, headings, active time, switches, exact kind, and event `titleOverride`; `restoreMap` accepts v1/v2, remaps ids, validates shapes with friendly errors, and excludes failed rows from groups (`packages/core/map-file.mjs:25-190`, `packages/core/day.mjs:22-53`). `eval/core-regressions.mjs` covers round-trip, failed rows, malformed inputs, and v1 restore. Browser/UI wiring was not re-executed here.
- **#2 High, quadratic pivots:** Fixed. `insights` tokenizes once and uses a postings index with a 200-pivot cap (`packages/core/day.mjs:205-249`). Regression test compares against a brute-force reference and checks 1,200-search timing; measured 34ms varied, 242-329ms identical across runs, versus a 2,000ms assertion.
- **#3 High, merge metadata/connections:** Fixed for the audited cases (richer record keeper, sections combined even if one side empty, next question/recap/options preserved, other projects' connections remapped, self-pointing absorbed connection removed; `packages/core/cluster.mjs:340-399`). Test added. One untested edge remains: see remaining issue 2.
- **#4 Medium, Wikipedia pages:** Fixed. Wikipedia pages join only when the title has two or more non-Wikipedia tokens (focused topic); broad single-word pages stay loose (`packages/core/cluster.mjs:195-207`). Test covers both.
- **Naming/cache/perf:** `clusterName` now requires more than half of members, rarity lookup is cached, and dev baseline counts are unchanged (100/121).

### UI audit (`audit/ui.md`)

- **High, large list auto-expands every page:** Fixed. Loose lists expand only up to 12 pages, expanded branches render at most 36 children plus a "+N more pages — open List" node (`apps/day/day.mjs:35`, `:271-274`, `:397-437`; CSS `.node.more`). Source review only for visual result.
- **High privacy, onboarding pre-checks search terms:** Fixed. Checkbox is unchecked in HTML and mirrors `settings.richCapture` (`apps/extension/welcome.html`, `welcome.js:117-125`); static test added.
- **Medium, sample deletes extension map:** Fixed (see extension #2).
- **Medium, extension blank on startup:** Fixed. `boot()` catches and renders recovery; welcome/popup catch `sendMessage` rejections (`apps/day/day.mjs:1023-1060`, `apps/extension/welcome.js:7-13`, `popup.js:27-60`).
- **Medium, Projects controls don't revert / toast off-screen:** Fixed; failure reloads stored state and toast is fixed-position (`apps/web/projects.mjs:116-126`, `apps/web/projects.css:40-43`).
- **Medium, generic error dialog / stale step target / search snippets:** Fixed in source: contextual `fail()` titles, missing-target step card, snippet field rendered in search results (`apps/day/day.mjs:542-555`, `:693-709`, `:910-915`). **However the snippet change introduced a new callback bug; see remaining issue 1.**
- **Accessibility/focus/labels/button types:** Largely fixed: nav focus restoration, `role="region"`, labeled zoom output, `role="status"` progress messages, `type="button"` added in HTML/generated controls. Not screen-reader tested.
- **Medium, reuse tabs for popup/Projects actions:** Fixed in source (`popup.js:13-32`, `projects.mjs:23-42`).
- **Medium, per-site exclude confirmation:** Fixed with two-click confirm and timeout (`projects.mjs:168-194`). No undo.
- **Low, second Shift-click link:** Fixed (`day.mjs:950-953`). **Extension page move/remove/add:** enabled (`day.mjs:585-607`).
- **Not implemented:** pinch-to-zoom on touch; mobile `.demoActions` still hidden at narrow widths; extension runtime accessibility not tested.

### Reliability audit (`audit/reliability.md`)

- **#1 High, import preview crash on failed rows:** Fixed in source: `eventUsable`/`safeHost` guards used in preview, rows, items, citations, and restore; backup preview keeps failed rows checked for full restore (`apps/day/day.mjs:32-34`, `:152-214`, `:262-280`, `:512-515`). Core backup failed-row round-trip is tested in Node; full browser flow not rerun here.
- **#2 High, extension save failure/revision:** Fixed in UI: serialized save chain, revision updated only after acknowledgement, distinct conflict/invalid/storage errors, outdated modal offers Download/Reload instead of reloading (`apps/day/day.mjs:51-97`). `day:save` remains shallowly validated; see remaining issue 3.
- **#3 High, backup restore metadata:** Fixed (see core #1).
- **#4 High privacy, late title:** Fixed (see extension #1).
- **#5 Medium, retention ignores kept pages:** Fixed for named events/groups, groups with goal/facts, steps, and links to notes (`apps/extension/store.mjs:162-189`). See remaining issue 5 for scope limits.
- **#6 Medium, silent background capture write failures:** Partially fixed. Errors are now logged with `console.warn` instead of fully swallowed (`apps/extension/background.js:10`), but there is still no user-visible error state for a failed tab capture write; see remaining issue 3.
- **#7 Malformed backups / #8 duplicate source ids:** Fixed and covered by `eval/core-regressions.mjs`.
- **#9 Red test entrypoint:** Partially addressed. README documents the still-failing dev benchmark (21/121, unchanged) and lists separate passing gates; `npm test` still exits nonzero at the first step. `eval/extension.mjs` added logic checks, but background service-worker code still has no direct Node tests.
- **Other reliability items:** IndexedDB retry/version handling added (`apps/day/library.mjs`); cross-tab modal no longer reloads immediately; backup schema v2 added; local server allowlist added and smoke-tested; portable `check.mjs` path fixed; README added; history permission cleanup no longer fails the import; excluded-host double-click confirm added.

## Remaining issues

1. **[Medium, UI regression] New snippet parameter breaks array callbacks in four views.**
   - `item(id, snippet = '')` (`apps/day/day.mjs:512-514`) is passed directly to `Array.prototype.map` at `apps/day/day.mjs:517` (`g.ids.map(item)` in List), `:527` (`s.detour.map(item)` in Insights), `:607` (`g.ids.map(item)` in theme details browsing trail), and `:720` (`ids.map(item)` in meaning search results).
   - `map` passes the array index as the second argument. For every item after index 0, `snippet` is a truthy number, so the UI renders an unwanted numeric `<span class="snippet">1</span>` (then `2`, `3`, ...) under page titles.
   - Fix: use `id => item(id)` in those map callbacks, or only render snippets when `typeof snippet === 'string'`.
2. **[Low, core merge metadata] Merged project can keep a self-connection.**
   - `mergeFragmentProjects` copies `drop.recap.connections` into `keep.recap.connections` (`packages/core/cluster.mjs:367-373`). The remap loop only removes connections whose `other === dropId` from `keep` (`:381-397`). A connection from `drop` to `keep` therefore becomes `{ other: keep.id }` on `keep` itself.
   - Probe: with `research-b` connecting to `research-a` and both merging, `merged.recap.connections` contained `{"other":"research-a","text":"B points to A"}`. UI only renders connection text, so impact is limited, but it is stale metadata. Filter `c.other === keepId` when merging into `keep` (or before copying from `drop`).
3. **[Low/Medium, reliability residual] Background capture errors are still not user-visible, and `day:save` validation is shallow.**
   - `serial()` catches background capture task errors and only logs `console.warn` (`apps/extension/background.js:10`); popup/status have no error field to show capture write failures.
   - `day:save` checks only that `map` is an object with `events` and `groups` arrays (`apps/extension/store.mjs:313-325`); no size or nested-shape validation. Storage quota failures during map save are surfaced by the UI toast, but malformed/oversized maps can still be stored until quota rejects them.
4. **[Low, extension UX] Cross-tab listener can show the outdated modal on the home page or demo map.**
   - `chrome.storage.onChanged` calls `outdated()` for any map written by another tab (`apps/day/day.mjs:1045-1050`) without checking that this tab currently has a real saved map. A map created/updated in another tab while this tab is on home or a local demo shows a blocking "Thread changed in another tab" modal with nothing at risk. Guard with `state && !state.demo` for the `else` branch.
5. **[Low, docs/code scope] Keep-set does not cover every phrase in the README sentence.**
   - README says pages someone "named, noted, moved, or kept" stay until deleted. `mapKeptIds` (`apps/extension/store.mjs:162-189`) covers renamed/annotated events/groups, steps, and note links, but a page only moved to a new theme or linked to another page has no marker in the map that `mapKeptIds` recognizes. The saved map itself still keeps the page; only the raw-capture retention exemption is narrower than the sentence implies. Consider a small correction to README wording or add moved/linked markers.
6. **[Known, not regressions] Dev benchmark remains red at 100/121 (21 failures), same baseline as before fixes; README states this accurately. Real Chrome extension behavior, permission gesture, touch pinch zoom, and a packaged release archive were not verified.**

## Summary

All six high-priority audit defects (late-title privacy leak, sample map deletion, backup metadata loss, quadratic pivots, merge metadata loss, import crash on failed rows) and most medium findings are fixed with passing regression coverage. Test gates pass except the documented pre-existing dev benchmark failure. The new snippet rendering regression in `apps/day/day.mjs` should be fixed before considering the UI work complete; the merge self-connection and the low-priority residuals above are small follow-ups.
