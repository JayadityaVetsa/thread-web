# Thread UI and usability audit — round 3

Scope: HEAD `c493862` on branch `freebuff/53da34a7453332e17f8f4e82`. This is a fresh, read-only audit of `index.html`, `apps/day/*`, `apps/extension/welcome.*`, `apps/extension/popup.*`, and `apps/web/projects.*`. I did not edit product code, tests, or git state. No Chromium or Chrome binary is available, so all findings come from source inspection and Node probes; no browser, visual, touch, or screen-reader behavior was executed.

## Checks and probes run

- `node eval/ui-regressions.mjs` → exit 0; 7 checks passed (`map display name`, `search title`, `normalizeStoredMap` repair/reject compatibility, `mergeThemeRecords`, `chromeVisits`).
- `node eval/keyboard.mjs` → exit 0 (`keyboard check passed; groups= 1`).
- `node scripts/check.mjs` → exit 0 (`check passed: 49 modules, 2 JSON files, 7 manifest assets, model assets OK`).
- Node probe 1: built a map whose theme has `sections`, `options`, `nextQuestion`, and `recap.found` referencing event `v0`; applied the same cleanup as `detach('v0', true)` and exported/restored through `mapFile` → `readDay` → `restoreMap`. Result: `restore failed: Invalid or incomplete Thread map. Open a complete Thread map backup.` The undeleted metadata still contained `v0`.
- Node probe 2: `normalizeStoredMap` accepted groups `g0:['v0']` and `g1:['v0','v1']`, `validSavedMap` returned `true`, but the same backup round-trip threw the incomplete-map error.
- Node probe 3: `normalizeStoredMap` accepted `links:[{a:'g0',b:'v1'}]` and kept the object without `reason`; it also accepted a group with string values for `facts`, `sections`, and `recap.found` (`factsType: 'string'`, etc.).
- Source probes (no DOM): traced `linkFrom` through non-link actions, backup selection counts, save failure paths, modal focus handling, web storage writes, popup/Projects tab lookup, and touch pointer/wheel handlers.

## Findings

### High

#### 1. Removing a page leaves dangling research metadata, so an exported complete map cannot be restored

**Evidence:** `apps/day/day.mjs:661-680` (`detach`) removes the page from the theme and events, deletes positions, steps, links, and hidden entries, and clears `g.facts` / `g.sources` / `g.goal`. It does not clean event references inside `g.sections[].ids`, `g.options[].sourceIds`/`ids`, `g.nextQuestion.ids`, or `g.recap.found[].sourceId`. The details panel then counts stale section members (`apps/day/day.mjs:647-649`). `restoreMap` validates those references with `visit(...)`, which fails for a missing event (`packages/core/map-file.mjs:112-121, 122-128, 129-140, 150-155`).

**Reproduction (Node probe 1):** a theme with one event referenced by a section, an option, a next question, and a recap finding is cleaned by `detach`; `mapFile` writes the stale IDs, and `restoreMap(file, readDay(file).events)` throws `Invalid or incomplete Thread map. Open a complete Thread map backup.`

**Impact:** “Remove” silently corrupts the backup contract. The current map stays usable, but the downloaded complete map fails to open later. Moving a page (`place` calls `detach` without erase) leaves stale section/option/question references and wrong section counts. In addition, `g.sources?.includes(id)` deletes the entire theme `goal`, `sources`, and `facts` when a source page is deleted or moved out (`:672-674`), even though the goal text may still be useful.

**Recommendation:** centralize reference cleanup for removal and moves: remove the event ID from sections/options/nextQuestion/recap found (and drop or remap empty metadata), remap group references in recap connections when a group disappears, and decide whether a removed source should clear only that source or the whole goal. Add a regression that deletes a page with all metadata kinds, exports, and restores the map.

### Medium

#### 2. Legacy maps with overlapping groups open and save, but their backups cannot be restored; deletion only cleans the first owner

**Evidence:** `normalizeStoredMap` deduplicates only within each group (`apps/day/map-model.mjs:53-70`), so a legacy map where `v0` is in both `g0` and `g1` is accepted. `validSavedMap` also accepts overlaps. `restoreMap` rejects duplicate membership (`occupied.has(v)` at `packages/core/map-file.mjs:88-95`). `detach` finds only the first owner with `state.groups.find(...)` (`apps/day/day.mjs:662`).

**Reproduction (Node probe 2):** normalized overlap map → `validSavedMap` true → backup round-trip throws `Invalid or incomplete Thread map`. After deleting or moving `v0`, the second group still lists `v0`.

**Impact:** Old saved maps remain visible and editable but cannot be restored from a complete backup. Removing a page from an overlap map can leave it in another theme while its event is deleted.

**Recommendation:** repair ownership on load (assign each event to one chosen/first group, or move extras to `loose`) and enforce the same rule on save; make `detach` remove the page from every group, not only the first. Add an overlap backup round-trip test.

#### 3. Backup review with blocked rows can count disabled rows as visits and fail after the last usable page is unchecked

**Evidence:** `updateCount` (`apps/day/day.mjs:248-252`) sets `full` to true whenever all events are in the date range. For a complete backup it then uses `usable = pending.range` (including disabled failed rows) and counts rows not in `excluded`. Unchecking a usable row adds its ID to `excluded` but `full` stays true, so a disabled failed row is still counted. The button can read “Map 1 visit” for a single blocked row. `act('analyze')` (`:965-970`) then creates `chosen` containing only that failed row, passes it to `start`; `start` does not treat it as a complete restore (`:301`, event count mismatch), filters `eligible` to an empty array, and runs `run([])`, which fails with a selection error.

**Impact:** A backup containing a blocked page gives misleading counts and an enabled action that leads to an error when all usable pages are unchecked. “Only checked pages will be saved” is also inaccurate because a checked-disabled blocked row is counted.

**Recommendation:** compute `selectedUsable` separately from `failed`, enable “Restore map” only when every usable page is still selected (and all range rows are present), and show “Select at least one page” when no usable page is selected. Add a review-dialog test with one usable and one failed backup row.

#### 4. Link mode stays active invisibly through unrelated actions

**Evidence:** `act('link')` sets `linkFrom=id`, clears `focus`, hides the details panel, and shows a toast that auto-hides after 5 seconds (`apps/day/day.mjs:1003-1006`, `:47-53`). `linkFrom` is cleared only by view switching, selection/link completion, undo, map switch, and erase (`:837-838`, `:987-990`, `:1015-1018`, elsewhere). `note`, `word`, `rename` (`:1001`), `search` (`:1020`), `menu`, zoom/fit/arrange, and canvas pans do not clear it.

**Reproduction (code path):** open theme A → **Link** → click **Note** in the map toolbar → save the note → click node B. `act('select')` still sees `linkFrom === A` and calls `link(A, B)` instead of selecting B. The toast is already gone, and the panel is hidden, so the user has no visible indication that link mode is still on.

**Impact:** Accidental links are created, the intended node is not opened, and keyboard/screen-reader users have no persistent state to cancel.

**Recommendation:** cancel link mode on any non-link dialog/action, or render a persistent “Linking from … · Cancel” status with an accessible cancel button; make zoom/pan optionally keep link mode only if it is clearly visible. Add a state-transition test.

#### 5. A failed save leaves edits unsaved after a transient toast; there is no persistent warning or retry

**Evidence:** `save()` reports extension storage failures only through `toast(..., 10000)` (`apps/day/day.mjs:94-100`) and web storage failures through `toast(..., 10000)` (`:103-110`). `toast()` hides itself after the timeout (`:47-53`). No dirty flag, unsaved banner, download/retry action, or block on leaving is set; `change()` still draws the new in-memory state (`:118-121`). On extension acknowledgement, `notifySaved()` only suppresses the success toast on failure (`:112-116`).

**Impact:** If browser storage is full, unavailable, or `day:save` rejects a map, the only warning disappears after 10 seconds. The user can keep editing and close the tab with no remaining sign that the map is not saved. Web quota failure has the same gap.

**Recommendation:** keep a persistent “Not saved” banner with **Download a copy** and **Try again** until a save succeeds, and show a saving indicator while an extension write is queued. Do not clear the warning on timer; clear it only after acknowledgement. Add a fake-storage failure test if a DOM harness is added.

#### 6. Web multi-tab protection is check-then-write and can lose edits

**Evidence:** For web maps, `current()` compares `localStorage.getItem(key)` with `stored` (`apps/day/day.mjs:74-77`), then `save()` serializes `state` and calls `localStorage.setItem` (`:103-107`). There is no revision in the stored object, no compare-and-swap, no lock, and no `BroadcastChannel`; the `storage` event that triggers `outdated()` is asynchronous (`:1051-1056`).

**Impact:** Two web tabs can both pass `current()` before either write arrives, then the later `setItem` silently overwrites the earlier tab's edit. The extension path has serialized revisions; web maps do not.

**Recommendation:** add a revision/compare step using `navigator.locks` (with fallback), `BroadcastChannel`, or a storage revision protocol; re-check ownership immediately before writing and surface the existing conflict dialog when stale. Test with two fake storage clients or a browser harness.

#### 7. `normalizeStoredMap` accepts link and theme shapes that crash map drawing, details, or search

**Evidence:** `normalizeStoredMap` deletes a non-string `link.reason` (`apps/day/map-model.mjs:94-103`), but `edges()` unconditionally calls `l.reason.slice(0, 22)` for every non-user link (`apps/day/day.mjs:524`). Node probe 3 confirms `links:[{a:'g0',b:'v1'}]` is accepted and keeps no `reason`. The same normalizer does not validate nested theme metadata: string `facts`, `sections`, or `recap.found` are passed through untouched (probe 3). Renderers assume arrays: `recap.found.map` (`:641`), `recap.connections.map` (`:644`), `g.facts.map` (`:655`), `g.sections.filter`/`.map` (`:647-649`), and `(n.sections??[]).map` in `findInMap` (`:765`).

**Impact:** A corrupted or older saved map can pass boot normalization, then throw during `draw(true)` in `edges()` (shown by the existing boot recovery screen) or crash theme details and search later. The normalizer's contract is to make stored maps safe before rendering, but these nested fields are left unsafe.

**Recommendation:** normalize or reject nested metadata types and reference arrays, always provide a string `reason` (default `''`), and guard renderers with `Array.isArray` as a second layer. Add Node regression cases for missing `reason` and non-array metadata.

### Low / accessibility / UX gaps

#### 8. Touch users cannot pinch-zoom the map; keyboard users cannot pan it

**Evidence:** `.canvas` sets `touch-action:none` (`apps/day/day.css:47`), wheel events are the only continuous zoom path (`apps/day/day.mjs:1110-1113`), and `pointerdown` ignores every non-primary pointer (`:1114-1116`). There is no two-pointer distance/centroid handling. Zoom only changes through the small +/- and Fit buttons. The canvas is a non-focusable `<div role="region">` (`:357`); arrow keys move a focused node only (`:1102-1108`) and cannot pan the canvas.

**Impact:** On a phone or tablet, pinch does not zoom because the browser gesture is disabled and the app ignores the second finger. Keyboard-only users cannot pan the map. Both are high-value parity gaps for a canvas workspace.

**Recommendation:** track two active pointers for pinch zoom around their midpoint, or provide a documented touch gesture that does not fight browser zoom. Add keyboard pan shortcuts when the map region or a node has focus, and expose them in the menu/help text.

#### 9. Popup and Projects “Open map” keep an existing tab’s old hash

**Evidence:** Both `openPage` helpers update the tab URL only when the requested path contains `#` (`apps/extension/popup.js:18-23`; `apps/web/projects.mjs:30-35`). If an existing Thread tab is at `index.html#sample` or `index.html#captured`, requests for `index.html` activate it without clearing the hash.

**Impact:** After the workspace has already loaded, the tab stays in the sample/captured state rather than opening the current map; a later reload re-runs the sample or captured import. Users may see the wrong view after clicking “Open map” or “Continue”.

**Recommendation:** set `patch.url = target` whenever the existing URL differs from the target (or explicitly clear the hash for map targets), for both popup and Projects. If preserving state is desired, use an explicit in-page message instead of a stale hash.

#### 10. Modal focus is lost for dialogs without inputs and after panels re-render

**Evidence:** `modal()` only calls `.focus()` on the first input/textarea (`apps/day/day.mjs:41-46`). Dialogs without inputs include Map options, Erase confirmation, Start a link, Combine with, failure dialogs, and delete-map confirmation. When `modal()` replaces the contents of an already-open dialog, the previously focused button is removed and no replacement focus is set. `draw()` restores focus only for header buttons in `#views`/`#actions` (`:348-366`); when details is re-rendered with `details(focus, false)` after a change, its buttons are replaced without restoring focus (`:631-659`). `fail()` uses a plain `<p>` without `role="alert"` (`:1040-1044`).

**Impact:** Keyboard and screen-reader users can lose their place after opening a confirmation or acting inside the details panel; error messages may not be announced as alerts. Visual layout cannot be checked here, but the focus flow is directly visible in source.

**Recommendation:** in `modal()`, focus a sensible target (heading with `tabindex="-1"` or primary/close button) for every dialog, restore focus to the opener on close, and preserve the focused control across details re-renders. Add `role="alert"` to failure text and verify with a DOM harness or keyboard browser test.

#### 11. Projects and popup async loaders have no request ordering guard

**Evidence:** `projects.mjs` `load()` has no sequence token (`apps/web/projects.mjs:107-129`); every settings toggle (`:141-150`) and site action calls `load()` without disabling controls. `popup.js` `render()` similarly awaits `projects:status` and applies results (`apps/extension/popup.js:45-99`), while the capture toggle starts another `render()` (`:113-123`).

**Impact:** Rapid setting changes or repeated popup refreshes can resolve out of order and render an older snapshot/status over a newer one (for example, a checkbox or site list reverting visually). The background worker serializes writes, but the page does not guard stale reads.

**Recommendation:** add an incrementing request token (or AbortController) and ignore stale responses in both pages; disable or queue controls while their update is in flight. A small fake-send DOM test would cover it.

#### 12. Blocked rows are counted as visits but cannot be found in Map or List; capture errors have no recovery action

**Evidence:** Failed/blocked rows stay in `state.events` and are counted in the header (`apps/day/day.mjs:354`). `listView()` renders only groups and notes (`:567-569`), and `place()` only renders group members (`:413-481`), so failed rows are reachable only through search (which iterates all events at `:763-766`). Separately, popup shows `status.captureError` through `showError()` (`apps/extension/popup.js:67-68`) but hides the retry button at the start of render (`:46`) and only shows it for status failure (`:53`); Projects shows `#captureWarning` (`apps/web/projects.mjs:80-84`) with no retry or clear action.

**Impact:** A user who restores a backup with blocked pages sees them in the visit total but cannot see them in List or Map without guessing search text. A storage capture error gives no direct way to retry or dismiss it in either surface.

**Recommendation:** show a small “Blocked pages” section or badge in List (with details/removal) and either exclude them from the visit count or label them separately. Add a **Try again** / dismiss action to capture error notices and refresh status after clearing.

#### 13. A history-read error can lose the “permission remains” warning

**Evidence:** `chromeVisits` records `warning` in `finally` (`apps/day/history.mjs:24-38`), but if `history.search` throws or the 5,000-URL limit rejects (`:9-10`), the function throws before returning `{rows, warning}`. `act('readHistory')` awaits the request (`apps/day/day.mjs:941-947`) and the click handler sends the error to `fail()`; the local warning is discarded.

**Impact:** If Chrome keeps the history permission after a failed read, the current error dialog does not tell the user. The Projects page can show it later if opened, but the user is not warned at the point of failure.

**Recommendation:** attach the permission warning to the thrown error (or return a cleanup status separately) so the failure dialog can include “Remove history access in Chrome settings”, and verify with a fake API whose `remove` fails and `search` rejects.

#### 14. Small copy/state inconsistencies

**Evidence:** Projects' rich toggle helper says turning it off “removes stored search terms from captured visits” (`apps/web/projects.html:46`), but `redactRichEvents` also strips section/variant fields and drops query-bearing search events; the toggle success toast says “Search terms will be kept for new visits and imports” (`apps/web/projects.mjs:151-153`), omitting sections and variants. The handling for `rich` is described more fully in the paragraph below the controls (`projects.html:57`). Deleting a note (`apps/day/day.mjs:1011`) leaves stale note IDs in `state.hidden`, unlike event removal (`:680`); backups drop those hidden pairs but the in-memory state accumulates dead keys.

**Impact:** Privacy copy understates what rich capture stores and what turning it off removes; stale hidden keys are harmless today but make state drift. Low priority, but worth aligning with the actual privacy policy.

**Recommendation:** use “search terms, sections, and variants” consistently in labels, toasts, and confirmation copy; clean hidden pairs for removed notes as well as events; add a small copy/claim test.

## Missed opportunities and architectural notes

- **Single cleanup path for map references.** Removal, moves, group merge, note deletion, and backup normalization each update a different subset of references. A pure `removeItem(map, id)` / `remapItem` helper in `map-model.mjs` would prevent findings 1, 2, 7, and the stale hidden key.
- **Shared persistence protocol for web and extension maps.** The extension has revision-aware acknowledgements; web mode still relies on localStorage and an asynchronous event. A small storage adapter with revisions would unify conflict, dirty, and retry behavior.
- **Recovery/retry affordances:** persistent save status, capture-error retry, and a visible blocked-page list would turn existing error states into actionable ones.
- **Keyboard/touch map parity:** pinch zoom, keyboard pan, and visible focus instructions; the map is the product's main workspace.
- **Active-map backup:** the active web map still lives only in localStorage while older maps live in IndexedDB; a second copy or export prompt on repeated storage failure would reduce loss risk.
- **DOM-level regression tests:** many of these paths (save acknowledgement, modal focus, backup review counts, details metadata cleanup) are not covered by Node model tests. A small DOM harness or browser smoke test would catch them.

## Not verified

No Chromium/Chrome runtime was available. Real rendering, responsive layout, touch pinch/pan, keyboard tab order, screen-reader announcements, actual `chrome.permissions` prompts, service-worker timing, and IndexedDB UI behavior were not executed. The report makes no visual verification claim. No product, test, or git files were changed; only this report was created.
