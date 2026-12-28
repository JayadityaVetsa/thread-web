# Thread Round 7 Workspace UI Audit

Scope: HEAD `320d381` on branch `freebuff/53da34a7453332e17f8f4e82`. This is a fresh, read-only audit of the workspace UI: `apps/day/*`, `apps/shared/extension-ui.mjs`, `index.html`, `apps/day/day.css`, `eval/ui-regressions.mjs`, `eval/keyboard.mjs`, and UI-facing contracts in `apps/day/map-model.mjs` and `packages/core/map-file.mjs`. I inspected the current files directly and used targeted Node probes; I did not rely on earlier audit reports as proof. Node is v24.22.1 and npm is 11.19.1. No Chromium or Chrome binary is installed. I did not run `npm test`, release packaging, package-extension, perf, or anything that writes `dist/`.

Only `audit/round7-ui.md` was written. Other untracked round-7 audit reports were not touched.

## Checks and probes run

| Check / probe | Observed result |
| --- | --- |
| `node eval/ui-regressions.mjs` | Exit 0; 29 passing `ok -` lines (28 `check()` plus one `checkAsync()`), `ui regressions passed`. |
| `node eval/keyboard.mjs` | Exit 0; `keyboard check passed; groups= 1`. This file tests core grouping, not keyboard events, focus, or DOM shortcuts. |
| `node scripts/check.mjs` | Exit 0; `55 modules, 134 local imports, 11 HTML assets, 4 JSON files, 7 manifest assets, model assets OK`. |
| IndexedDB-discard probe | Node has `indexedDB` undefined; importing `apps/day/library.mjs` and calling `discard('u1')` rejected with `Browser storage is unavailable. Download your map before switching.` |
| Stored-map backup probe | `mapFile()` output keys were `events,expanded,format,groups,hidden,links,name,notes,pasted,positions,steps,version`; `sources` and `demo` were absent. `restoreMap()` output also had no top-level `sources` or `demo`. |
| Saved-limit probe | A map with 2,000 notes plus one extra note returned `validSavedMap(...) === false`; `normalizeStoredMap(...)` threw `This saved map has invalid notes. Download a copy or start fresh.` |
| Malformed-flag probe | A usable event with `failed: 'yes'` normalized to an event without `failed`; `storedMapInfo(...).readable` was `true`. |
| Reserved-ID probe | A map with an unowned event and note `id: 'loose'` normalized to group `{ id: 'loose-2', title: 'Reading list', ids: ['v0'] }` with the note kept as `loose`. `storedMapInfo(...).readable` was `true`. |
| Unsorted-event probe | `normalizeStoredMap` preserved event times `[300, 100, 200]` in input order. |
| Dense Fit-map math probe | For 400 nodes (20 grid columns), `fitMap()` needs zoom about `0.184`, clamps to `0.5`, and covers about `2990px` of world width in a `1144px` viewport. |
| Static source review | Read `day.mjs`, `map-model.mjs`, `library.mjs`, `history.mjs`, `sample.mjs`, `day.css`, `index.html`, `extension-ui.mjs`, `map-file.mjs` relevant sections, and UI regressions. |

## Findings

### 1. [Medium, data loss / contract] Complete-map backup drops capture links and the sample flag

**Evidence**

- `README.md:89` says **Download complete map** writes visits, groups, notes, links, layout, next steps, research recaps, section data, failed-page markers, and **capture links when present**.
- Native capture starts add `state.sources` at `apps/day/day.mjs:403-405`, and extension boot reads `rawState.sources` at `apps/day/day.mjs:1422`.
- **Map options → Download complete map** calls `mapFile(state)` at `apps/day/day.mjs:931-936`.
- `packages/core/map-file.mjs:96-101` destructures only `events, groups, notes, hidden, expanded, links, positions, name` and returns `pasted` and `steps`; it never copies top-level `sources` or `demo`. `restoreMap` returns fixed fields at `packages/core/map-file.mjs:261` and also has no top-level `sources` or `demo`.
- Probe output confirmed `mapFile()` and `restoreMap()` both omit `sources` and `demo`.

**Impact:** The advertised complete backup loses capture-source pairs and the sample-map marker. Restoring a backup of an extension capture map no longer marks it as captured, and restoring a downloaded sample map turns `SAMPLE DAY` into an ordinary `MY DAY` map.

**Recommendation:** Copy and validate top-level `sources` and `demo` in `mapFile`/`restoreMap` (with the same limits as `validSavedMap` and `normalizeStoredMap`), or correct the backup promise if loss is intended. Add a round-trip regression for both fields.

### 2. [Medium, privacy control] Web erase fails when IndexedDB is unavailable

**Evidence**

- The web `clear` action awaits `discard(uid)` at `apps/day/day.mjs:1205-1208` before it removes the `localStorage` map (`localStorage.removeItem(key)` later in `clear`).
- `apps/day/library.mjs:12-18` and `:29` reject `open()` when `indexedDB.open` is unavailable or errors, and `discard` is `run('delete', uid)` at `apps/day/library.mjs:54`.
- In contrast, `switchMap` already treats the same cleanup as best effort at `apps/day/day.mjs:324`.
- Node probe: `indexedDB` was undefined, and `discard('u1')` rejected with `Browser storage is unavailable. Download your map before switching.`

**Impact:** On browsers or profiles where IndexedDB is blocked, private, or temporarily failing, a user cannot erase the current web map even though the map is stored in `localStorage`. The action stops with an error modal and leaves the saved map in place. This defeats a privacy control on the exact storage failure path the app otherwise tolerates.

**Recommendation:** Make IndexedDB discard best effort in `clear`, or remove the active `localStorage` entry before the optional library cleanup. Keep the extension's serialized delete path unchanged. Add a regression with a rejecting `discard`.

### 3. [Medium, data integrity] Workspace mutations can create maps that fail save/load limits

**Evidence**

- `saveText` pushes a new note with no cap at `apps/day/day.mjs:823-830`; user links push at `:812-816` and `:842`; new themes push at `:1052`.
- The save contract enforces limits that the workspace does not: `validSavedMap` rejects more than 2,000 notes at `apps/extension/store.mjs:332-333`, more than 4,000 groups at `:298`, and more than 6,000 links at `:425`. `normalizeStoredMap` rejects more than 2,000 notes at `apps/day/map-model.mjs:191-192`, groups over 4,000 at `:100`, and links over 6,000 at `:393`.
- The web save branch writes `JSON.stringify(state)` directly to `localStorage` at `apps/day/day.mjs:150-151` without validating the map.
- Probe: adding a 2,001st note produced `validSavedMap(...) === false`, and `normalizeStoredMap(...)` threw `This saved map has invalid notes. Download a copy or start fresh.`

**Impact:** A user can add notes, links, or themes past the shared limits and continue editing. In the web app, the invalid map is written to `localStorage`; on reload, boot normalization fails and sends the user to the recovery error screen. In the extension, the background rejects the save asynchronously, leaving an in-memory map that cannot save until items are removed. No action warns the user before the limit is crossed.

**Recommendation:** Enforce the shared note/link/group limits before mutation (with a clear toast/validation message), and validate the map in the web save path (or share one save-validity check) so an unloadable map is never written silently. Add regression tests for the caps.

### 4. [Medium, usability / accessibility] Dense-map mode has incomplete guidance and navigation

**Evidence**

- Dense mode activates above 320 top-level nodes (`apps/day/day.mjs:56-57`). The map caption always inserts a hint at `apps/day/day.mjs:438`.
- However, `.panTip` is `display:none` on desktop at `apps/day/day.css:22`; it is only shown inside the `max-width: 680px` media block at `apps/day/day.css:208`. Desktop users therefore never see `Dense map. Open List for all pages.`
- `fitMap()` clamps zoom to `minZoom = compact ? .4 : .5` at `apps/day/day.mjs:653`, while `scale()` permits zoom down to `.18` at `apps/day/day.mjs:666-667`. For 400 nodes (20 columns at `300x140` spacing), the computed fit zoom is about `.184`, so **Fit map** stops at `.5` and covers about `2990px` of world width in a `1144px` viewport. The full map stays off-screen.
- Dense mode skips expanded-branch collision and child layout at `apps/day/day.mjs:558` and `:578`. `locate` at `apps/day/day.mjs:1004-1014` expands the owner, draws, and looks up `layout.find(n => n.id === id)`. On a dense map the page node is absent, so no centering occurs; the only warning checks the 36-child limit (`hidden`), so a page in the first 36 gets no notice and `Show on map` silently fails to show it.

**Impact:** Dense maps are fast and non-overlapping, but desktop users get no visible hint, **Fit map** cannot fit the map, and **Show on map** (or expanding a small dense theme) can appear to do nothing. Users may conclude the map is broken.

**Recommendation:** Show the dense-map hint at all viewport sizes, allow `fitMap` to zoom down to the dense-map range (or provide an explicit overview/List action), and make `locate`/`expand` tell the user when dense mode skips child nodes or route to List. Add tests for dense `fitMap`/locate behavior.

### 5. [Low-Medium, map validation] Non-boolean `failed` flags are silently normalized into usable pages

**Evidence**

- `apps/day/map-model.mjs:111` computes `const failed = event.failed === true;`. Any non-boolean value (`'yes'`, `1`, `{}`) falls into the usable branch; lines 124-128's clean copy removes `failed` when not true.
- `validSavedMap` requires `failed` to be boolean when present (`apps/extension/store.mjs:303`).
- Probe: `{ id: 'v0', time: 10, reopenUrl: 'https://example.org/a', failed: 'yes' }` normalized to an event with no `failed` marker, and `storedMapInfo(...).readable` was `true`.

**Impact:** A malformed or legacy map that intended a row to be a blocked/challenge row can turn it into an ordinary usable page after normalization. This conflicts with the save contract and can surface a base challenge URL as a normal source.

**Recommendation:** Reject non-boolean `failed` values (or define one explicit repair rule shared with `validSavedMap`), and add a regression for string/number/object flags.

### 6. [Low-Medium, map invariant] A note with ID `loose` corrupts the reading-list bucket

**Evidence**

- Note validation at `apps/day/map-model.mjs:194-196` rejects collisions with event IDs, raw group IDs, and note IDs, but does not reserve the synthetic `loose` ID.
- When an unowned usable page exists, `apps/day/map-model.mjs:212-218` looks for group `loose`; if absent, it picks the first free ID. With a note `loose`, the synthetic group becomes `loose-2`.
- UI code special-cases only exact `id === 'loose'`: merge targets exclude exact `loose` only (`apps/day/day.mjs:58`), and the Merge button excludes exact `loose` only (`apps/day/day.mjs:744`).
- Probe: events `v0` (usable) and `v1` (failed), a failed-only raw group, and note `{ id: 'loose' }` normalized to group `{ id: 'loose-2', title: 'Reading list', ids: ['v0'] }` plus note `loose`; `storedMapInfo(...).readable` was `true`.

**Impact:** The synthetic reading-list group is no longer recognized as the ungrouped bucket. It can be renamed, merged, or offered as a merge target like a normal theme, while the note ID collides with the reserved namespace.

**Recommendation:** Reserve `loose` in the shared ID rule for events, groups, and notes (or make UI consumers identify the synthetic bucket by a non-ID marker). Add a regression that normalizes a map with note ID `loose`.

### 7. [Low, ordering] Workspace assumes normalized events are sorted by time

**Evidence**

- `normalizeStoredMap` maps events in input order (`apps/day/map-model.mjs:103-112`) and never sorts them. Probe: times `[300, 100, 200]` remained `[300, 100, 200]` after normalization.
- `draw()` builds the heading date range from the first and last array items at `apps/day/day.mjs:429`: `fmt(state.events[0].time), fmt(state.events.at(-1).time)`.
- `resumeView()` offers recent sources by reversing the raw event array at `apps/day/day.mjs:721`: `[...state.events].reverse()`.
- The library summary already uses the earliest time via `Math.min` in `storedMapRecord`, so the list and workspace can disagree for the same legacy map.

**Impact:** A readable legacy or repaired map with unsorted events shows a reversed date range in the workspace heading and treats the oldest visit as the newest recent-source suggestion. Sorting behavior differs between the library card and workspace.

**Recommendation:** Sort normalized events by time with a stable tie-breaker (or compute `min`/`max` for the heading and sort before recency suggestions). Add a regression with shuffled event order.

### 8. [Low, consistency] Resume uses a different open-question source than details and the step action

**Evidence**

- `resumeView()` chooses `g.nextQuestion?.text || g.recap?.question` and targets `g.nextQuestion?.ids?.[0]` at `apps/day/day.mjs:716-719`.
- Details renders `recap.question` and hides the separate `nextQuestion` block whenever `recap.question` exists at `apps/day/day.mjs:757` and `:761`.
- The **Save as next step** action uses `group(id)?.recap?.question || group(id)?.nextQuestion?.text` at `apps/day/day.mjs:984`.
- Merged themes can contain both fields with different values: `mergeThemeRecords` keeps both `recap.question` (combined) and `nextQuestion.text` (combined) in `apps/day/map-model.mjs`.

**Impact:** For a merged or legacy theme that has both fields, the Resume suggestion can point at the hidden `nextQuestion.ids[0]` target while the visible open question and step action follow `recap.question`. The two paths can suggest different pages for the same open question.

**Recommendation:** Use one shared helper for question precedence and target selection in details, Resume, and the step action. Add a regression with both fields populated differently.

### 9. [Low, cross-module state] Boot keeps a raw invalid revision and can enter a permanent conflict loop

**Evidence**

- Extension boot sets `revision=rawState?.revision??null` before normalization at `apps/day/day.mjs:1422`.
- `normalizeStoredMap` deletes an invalid revision at `apps/day/map-model.mjs:474`.
- `day:save` compares `(message.expected ?? null) !== (map?.revision ?? null)` by strict equality at `apps/extension/store.mjs:564-568`.
- If a malformed stored extension map has an object or other invalid `revision`, boot normalizes the map but keeps the raw object in `revision`. The next save sends a structured-cloned object; the background reads the separately stored object; strict inequality reports `"Map changed in another tab."` on every save, and reload repeats the same state.

**Impact:** A legacy or externally damaged extension map with a non-string revision can open and then become unsaveable until the user downloads a copy and starts fresh.

**Recommendation:** Derive the client revision from the normalized map (and make the worker treat an invalid stored revision as null, or normalize it before comparison). Add a contract test for invalid revisions.

## Verified clean areas

- Escaping is consistently applied to user text and attributes through `esc`, `btn`, `item`, `details`, and `renderVisits`; `index.html` keeps a restrictive CSP and no remote script/style origins.
- The 29 passing UI regression checks cover normalized URL/time/ID/alias/expanded contracts, reserved prototype IDs, pinned-node overlap, link cleanup, last-usable-page protection, malformed library/home entries, normalized pending steps, history permission warnings, and round-6 stale-dialog/erase/save-warning patterns.
- Round-6 guards are present: serialized revisioned `day:delete`, conflict-screen protection from stale async completions, structured save warnings, `beforeunload` protection, IME Enter handling, empty Find prompt, merge-target check, focus restoration, pinch rebasing, and dense-grid non-overlap placement.
- `findInMap` returns no hits for an empty query; URL-only events render usable citations through `eventUrl`; library/home summaries use normalized records and earliest time; `reviewPlan` excludes blocked rows.
- Pure map normalization rejects invalid event URLs, non-integer/out-of-range times, event ID `loose`, duplicate IDs, dropped-group note alias collisions, and multiple expanded branches as covered by regressions.

## Architectural and test weaknesses

- **The workspace remains one DOM-coupled module.** `apps/day/day.mjs` is 1,451 lines and reads `document`, `location`, and `localStorage` at module load. Persistence, dialogs, focus, layout, and gestures are interleaved, which makes the defects above hard to prevent with pure tests.
- **UI tests are mostly source-string assertions.** `eval/ui-regressions.mjs` uses many `readFileSync`/`.includes()` checks; it cannot fail for hidden desktop hints, real Fit-map geometry, real IndexedDB failures, unstyled focus, or actual keyboard events.
- **`eval/keyboard.mjs` does not test keyboard behavior.** It imports core grouping and checks a desktop-keyboard scenario only; it never dispatches a key event, opens a modal, moves focus, or tests pan/zoom/link shortcuts.
- **Several state changes bypass a single mutation helper.** `expand`, `locate`, drag, pinch, and erase call `save()`/`draw()` directly or mutate storage separately, so limits, validation, undo, focus, and conflict handling can diverge by path.
- **Top-level `sources`/`captured` are write-only metadata.** The workspace writes `state.sources` for native captures and reads it only at boot, while backups drop it; `updated` is set once with `??=` on the live state and refreshed only when archiving.
- **Library delete uses raw map names.** `case 'forget'` builds its confirmation from `mapName(old)` using the raw stored record at `apps/day/day.mjs:1077-1082`, while the library list shows the normalized title; legacy maps can show two different names.
- **Dense mode has no DOM integration test.** The grid geometry is non-overlapping for unpinned nodes when springs and expanded collision are skipped, but the desktop hint, Fit map clamp, and `locate` behavior are untested in a browser.

## Missed opportunities

- Drag-and-drop import on the welcome screen and file dialog is still absent.
- The `+N more pages` map node is non-interactive; it tells the user to open List instead of opening the theme in List.
- The map canvas `aria-label` only describes arrow-key pan and zoom buttons; node arrow movement and Shift-click linking are not announced, and zoom changes have no live-region update.
- Section rows show counts and details but do not list or link the section's pages; options and facts are readable but not filterable.
- Library delete confirmations use raw legacy names, and `findInMap` does not search an event's raw `query` field when legacy titles are missing.

## Unverified browser limits

- No Chromium or Chrome binary was available. Real rendering, responsive layout, CSS specificity, focus rings, contrast, native dialog focus behavior, screen-reader announcements, actual keyboard navigation, IME composition, pointer/touch ordering, drag-release click suppression, and visual pinch/pan were not executed.
- The IndexedDB failure path was reproduced by calling `library.mjs` in Node where `indexedDB` is unavailable; real browser quota/private-mode behavior was not executed.
- The backup, limit, normalization, and dense-fit probes used Node and source arithmetic; real localStorage quota and extension background timing were not executed.
- No GitHub Actions/Node 20 run was made locally. No `npm test`, release, package, or perf command was run.
