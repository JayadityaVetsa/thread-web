# Thread UI audit, round 2

Scope: current HEAD `08ac18b`: `index.html`, `apps/day/*`, `apps/extension/welcome.*`, `apps/extension/popup.*`, `apps/web/projects.*`, and their CSS. This is an independent review; no product files were changed and no git commands were run. Chromium is not installed in this environment, so findings come from source inspection and Node probes, not live browser runs.

## Checks run

- `node scripts/check.mjs`: pass (`check passed: 46 modules, 2 JSON files, 7 manifest assets, model assets OK`).
- `node eval/keyboard.mjs`: pass (`keyboard check passed; groups= 1`).
- `node eval/extension.mjs`: pass (`extension checks passed`).
- Static ID probe for `projects.mjs`, `popup.js`, and `welcome.js`: all referenced IDs exist in their HTML (25, 18, and 6 IDs; zero missing).
- Static call-site probe: zero remaining direct `.map(item)` callbacks in `apps/day/day.mjs`; the earlier index-as-snippet regression is fixed.
- Node backup probe: a version 2 backup with a group `goal` but no `facts` or `sources` restores successfully and re-exports with `goal` and `facts: undefined`. This confirms the crash path in finding 3.

## Findings

### High

1. **Cancelled or late worker results can replace a newer dialog or map.**
   - `run()` uses one worker and one global `loading` flag (`apps/day/day.mjs:109-117`). There is no request token or cancellation.
   - `start()` opens a progress dialog, awaits `run()`, and then checks only `dialog.open` (`apps/day/day.mjs:258-283`). Closing the progress dialog clears `pending` (`:944-947`). If the user closes the progress dialog and opens another dialog before the worker finishes, `dialog.open` is still true. `start()` then continues with cleared or newer `pending` data, calls `switchMap`, closes the new dialog, and replaces the current map (`:218-230`, `:283`).
   - `merge()` has the same pattern: after `await run(...)` it checks only `dialog.open` and overwrites whatever modal is open with "Review merge" (`apps/day/day.mjs:667-673`).
   - While the old job runs, every action except Close is silently ignored (`apps/day/day.mjs:749`), so even a newly opened dialog appears broken.
   - Recommendation: give each async operation a token/AbortSignal and bind it to the specific dialog or pending object. Ignore results when the token changed or the dialog closed. Let Escape cancel the modal and terminate/ignore the worker result.

2. **Manual "Merge themes" loses research metadata and leaves stale recap data.**
   - `confirm()` copies only `titleOverride`, `goal`, `sources`, `facts`, and `ids` from the merge review; it deletes the right theme and does not merge or remap `sections`, `recap`, `nextQuestion`, or `options` (`apps/day/day.mjs:675-689`).
   - Right-theme sections, findings, open questions, and options disappear. The left theme keeps its old `recap` (`:589-597`), so theme details can show the old "RESEARCH GOAL" and old findings next to the new `goal` (`:607`).
   - The core fragment merge now preserves and merges this metadata, but the UI manual merge does not use it.
   - Recommendation: merge/remap all theme metadata on confirm (sections, recap fields, nextQuestion, options, sources, facts), deduplicate references, and clear or refresh stale recap fields. Add a regression test for a manual merge of two themes with distinct sections and questions.

### Medium

3. **A valid restored theme with a goal but no facts crashes the details panel.**
   - Backup validation accepts `goal` without `facts` or `sources` (`packages/core/map-file.mjs:105-110`), and the Node probe confirms `restoreMap()` returns `facts: undefined`.
   - `details()` renders `g.facts.map(...)` whenever `g.goal` is truthy (`apps/day/day.mjs:607`). Opening such a theme throws a TypeError; the global handler turns it into "Something went wrong" and the theme cannot be inspected.
   - Recommendation: normalize optional metadata on restore (`facts: []`, `sources: []`) and/or guard rendering with `g.facts?.length`. Cover this in a UI/details test.

4. **A malformed or incompatible saved web map can trap startup in a retry loop.**
   - The active web map lives only in `localStorage` (`apps/day/day.mjs:97-100`); `switchMap()` archives the old map to IndexedDB, then removes the new active map from IndexedDB (`:218-227`). There is no second copy of the active map.
   - `boot()` parses stored JSON but does not validate its shape, then calls `draw(true)` (`apps/day/day.mjs:1058-1063`). If the stored object has missing arrays or an empty `events` array, `draw()` throws and `bootError()` shows only "Try again" (`:1040-1043`), which reloads the same broken state. Web users have no "Open My maps", "Start fresh", or download recovery action on that screen.
   - Recommendation: validate the stored map shape before `draw()`; on failure, preserve a downloadable copy if possible and offer "Start fresh" and "My maps" recovery. Also consider saving the active web map in IndexedDB as a backup copy.

5. **Extension saves report success before the background confirms the write.**
   - In extension mode, `save()` queues an async task and returns `true` immediately (`apps/day/day.mjs:79-101`); the revision and error handling happen later in the task.
   - `change()` shows the success toast as soon as that synchronous `save()` returns true (`apps/day/day.mjs:105-108`). If the queued write later fails (quota, invalid map, background error), the UI has already said the change was saved; the in-memory state stays ahead of storage until a later failure toast appears. Closing the tab in that window loses the edit.
   - Recommendation: show a saving/dirty state until acknowledgement, show success only after `day:save` succeeds, and keep a visible "Not saved" state with download/retry actions on failure.

6. **Welcome page wording and settings-load failure are unsafe.**
   - `welcome.html` still says "Pages you name, note or move stay until you delete them" (`apps/extension/welcome.html:35`) even though moved pages are not protected by the keep-set; README was corrected but this onboarding page was not.
   - It also promises Chrome history permission is given back "straight away" (`welcome.html:20`), while cleanup is best-effort and may fail (`apps/day/history.mjs:31-35`).
   - If the initial `projects:settings:get` fails, the page shows an error but leaves Start and Sample enabled with default form values (`apps/extension/welcome.js:85-99`). Clicking Start then sends defaults with `onboardingDone: true` (`:47-56`), which can overwrite existing settings if a later save succeeds.
   - Recommendation: sync the copy with actual behavior, and disable Start/Sample with a Retry action until settings load succeeds.

7. **Touch users still cannot pinch-zoom the map.**
   - `.canvas` disables native touch gestures (`apps/day/day.css:47`, `touch-action:none`), while pointer handling tracks only one `drag.id` and never combines two pointers (`apps/day/day.mjs:1005-1028`). Mobile users can only use the zoom buttons for zoom.
   - The sample's quick actions are also hidden below 680px (`apps/day/day.css:205`), removing "Try Resume" and "Paste links" from the first-run sample on phones.
   - Recommendation: add two-pointer pinch scaling around the midpoint, or allow a documented touch gesture; keep the sample actions available in a compact form on mobile.

### Low

8. **Every window resize rebuilds the map and resets zoom/pan.** The resize listener calls `draw(true)` with no debounce (`apps/day/day.mjs:1039`). `draw(true)` recomputes layout and calls `fitMap()`, which resets user zoom and pan. Mobile keyboard open/close and window resizing trigger this repeatedly, and layout is synchronous (`forcePlace`/`separate`). Debounce with `requestAnimationFrame`, and preserve the current zoom/pan unless the user clicks "Fit map".

9. **The Undo toast is hard to reach by keyboard.** Toasts hide after 5 seconds (`apps/day/day.mjs:42-45`) and `#toast` is the last element in the body (`index.html`). The Undo button inside `role="status"` is not focused or announced as an action, so keyboard and screen-reader users may lose the chance to undo a destructive change. Give it a longer timeout, focus management or a keyboard shortcut, and expose the action clearly.

10. **`mapName()` ignores a renamed theme's `titleOverride`.** `mapName` uses `find(...)?.title` (`apps/day/day.mjs:217`) while rendering uses `title(g) = g.titleOverride || g.title` (`:30`). After a user renames the main theme of an unnamed map, My maps and the home continue card still show the original theme title.

11. **Failed rows cannot be found by their displayed title in search.** `findInMap()` uses `n.reopenUrl ? label(n) : n.title` (`apps/day/day.mjs:708`). Restored blocked rows have `reopenUrl: null`, so search uses the URL-derived `title` instead of the displayed label/page title; searching the visible title returns "No exact matches".

12. **"Show on map" can silently miss a page hidden by the 36-child cap.** `locate()` expands the owner theme and centers only if `layout.find(n => n.id === id)` finds a point (`apps/day/day.mjs:774-780`). A page beyond `MAX_EXPANDED_CHILDREN` is not in `layout`; details opens but the map does not show or explain the hidden page. Only the explicit Expand action shows the toast about the cap (`:895-898`). Add the same notice or scroll/focus the page in List.

## Missed opportunities

- **Unify web and extension save/conflict behavior.** Extension maps have serialized revisions and a conflict dialog; web maps use a non-atomic localStorage read/write and can still lose concurrent edits made at nearly the same time. A shared revision or `BroadcastChannel`/Web Lock path would make both clients consistent.
- **Recovery-first startup.** Validate stored maps and provide "Download copy", "Start fresh", and "My maps" on boot failure instead of a reload-only screen.
- **Reuse the core metadata merge in the UI.** Manual theme merging is the main user-facing merge path and currently discards the metadata the core now knows how to combine.
- **Keyboard/touch map parity.** Add pinch zoom, keyboard pan shortcuts, and visible focus instructions; keep mobile sample shortcuts reachable.
- **Add UI-level regression tests.** The current Node checks cover core and store logic, but not DOM renderers (`details`, `listView`, `resumeView`, merge, dialogs, boot recovery). A small DOM harness or browser test would catch the facts crash, stale-dialog race, and merge metadata loss.

## Top 3 recommended fixes

1. **Bind async worker operations to a token and dialog identity.** Ignore late results after close or cancellation, and stop silently swallowing actions while a stale job finishes (`day.mjs:109-117`, `258-283`, `667-673`, `749`, `944-947`).
2. **Fix theme metadata integrity and defensive rendering.** Merge sections, recap, nextQuestion, options, and references in manual merge; guard optional `facts`/`sources` in details; add a merge/details regression test (`day.mjs:589-607`, `675-689`).
3. **Harden startup and persistence recovery.** Validate stored maps before `draw()`, keep an active-map backup in IndexedDB, and offer recovery actions on boot failure; align welcome copy and disable onboarding actions when settings fail to load.
