# Thread Round 6 Workspace UI Audit

Scope: HEAD `941657d` on branch `freebuff/53da34a7453332e17f8f4e82`. This is a fresh, read-only audit of the workspace UI: `apps/day/*`, `index.html`, `apps/day/day.css`, `eval/ui-regressions.mjs`, and `eval/keyboard.mjs`. I did not edit product, test, configuration, or other audit files. The only repository file written is this report. Node is v24.22.1 and npm is 11.19.1. No Chromium or Chrome binary is installed. I did not run `npm test`, release packaging, package-extension, perf, or anything that writes `dist/`.

## Checks and probes run

| Check | Observed result |
| --- | --- |
| `node eval/ui-regressions.mjs` | Exit 0. 25 checks passed, 0 failed; `ui regressions passed`. |
| `node eval/keyboard.mjs` | Exit 0; `keyboard check passed; groups= 1`. This file tests core grouping, not keyboard events or DOM focus. |
| Empty-query probe | Extracted the current `findInMap` function from `apps/day/day.mjs` and called it with a 90-event state: `findInMap(state, '', 70)` returned 70 hits, first `{id:'g0',snippet:'Theme'}`, last `{id:'v68',snippet:'Title 68'}`. |
| Normalizer ID probes | `normalizeStoredMap` on an unowned event with `id:'loose'` created group `loose-2` with title `Reading list`. On a repairable overlap map, a note with the dropped group's ID `g1` was accepted while its position and step target were rewritten to the surviving group `g0`: `positions {"g0":{"x":4,"y":5}}`, `steps [{"target":"g0"...}]`. |
| Merge question probe | `mergeThemeRecords` kept both a `nextQuestion.text` (`Hidden next question?`) and a different `recap.question` (`Visible recap question?`), and `normalizeStoredMap` preserved both. |
| Merge target probe | With groups `[g0, loose]`, the merge-button predicate returned `true` but the merge-target list length was `0`. |
| Layout timing probe | Evaluated the actual `forcePlace` and `separate` functions extracted from `apps/day/day.mjs` on synthetic unpinned nodes: `forcePlace` at 250/500/1000/2000 nodes took 36/51/195/808 ms; `separate` once at 2000 nodes took 252 ms on this host. These are lower bounds before browser layout and DOM work. |
| Backup shape probe | A normalized map had keys including `sources`; `mapFile()` output and `restoreMap()` output both omitted `sources`. |

## Findings

### 1. [High, data loss] Extension erase bypasses serialized delete and can remove a map saved in another tab

**Evidence**

- `case 'clear'` in `apps/day/day.mjs:1123-1135` handles extension maps directly: it sets `clearing=true; state=null` at `:1129`, waits for `saveChain`, then calls `chrome.storage.local.remove(captureKey)` at `:1131`.
- The extension cross-tab listener at `apps/day/day.mjs:1323-1328` only opens the conflict screen when `state && !state.demo && map.writer !== writer`. Because `state` is already `null` during erase, a newer map saved by another tab is ignored. `clearing` only suppresses the reload path for a missing map at `:1326`; it does not guard the conflict path.
- The background worker serializes requests at `apps/extension/background.js:245-258`, and `day:save` checks the expected revision at `apps/extension/store.mjs:523-532`. A `day:delete` message exists at `apps/extension/store.mjs:536-537`, but the UI does not use it. The direct `storage.local.remove` bypasses that queue and the revision check.
- `resetBrokenMap` uses the same direct remove at `apps/day/day.mjs:891-897`.

**Impact:** If another tab saves while this tab is waiting for its save chain or removing the key, this tab can delete that newer map. The other tab then receives a storage removal and reloads to the home screen. The user loses a saved map without a conflict warning.

**Recommendation:** Delete through the serialized background message with the expected revision, or read and compare the current revision immediately before a guarded delete. Do not set `state=null` until the conflict check and delete finish. Handle the changed-revision response with the existing conflict screen.

### 2. [Medium] Async responses can overwrite another dialog or the conflict screen and trap the user

**Evidence**

- `case 'captured'` at `apps/day/day.mjs:1040-1045` awaits `chrome.runtime.sendMessage` with no loading dialog, dialog token, or stale check, then calls `preview()`, which calls `modal()` at `apps/day/day.mjs:57-65`.
- Library actions have the same missing-token pattern: `recall` awaits `recall(id)` (`:1000-1003`), `forget` awaits `recall(id)` then opens a modal (`:1010-1012`), and `confirmForget` awaits `discard(id)` then calls `showLibrary()` (`:1014`).
- The click rejection handler at `apps/day/day.mjs:1162-1165` calls `fail()` without checking `stale`; `fail()` always calls `modal()` at `:1139-1143`.
- Once `stale` is true, `act()` blocks every operation except `backup` at `:914`, and the dialog `cancel` event is prevented at `:1144`. The conflict dialog itself has no close button (`:92-96`). If an async completion replaces it with a normal modal, its Close button and Escape stop working.

**Impact:** A slow snapshot can overwrite a paste/search dialog the user opened meanwhile and lose the draft. The same race can replace the "Thread changed in another tab" screen with a review, library, delete, or error modal. The user is then trapped until manually reloading, and `Download my map` is no longer visible. Closing the library while `recall()` is pending still switches maps after the dialog is gone.

**Recommendation:** Capture a dialog token and check `stale`, `dialog.open`, and token identity after every await before calling `preview()`, `showLibrary()`, or any modal. Guard the click rejection handler and `fail()` when `stale`. Never replace the conflict dialog with another modal.

### 3. [Medium] Layout work grows quadratically with valid map size and multiplies with expanded themes

**Evidence**

- `normalizeStoredMap` accepts up to 2,000 events (`apps/day/map-model.mjs:100`), 2,000 notes (`:194`), and up to 4,000 expanded IDs (`:423`); nonempty groups can be as many as events, so a valid saved map can produce up to 4,000 top-level nodes before expanded children.
- `forcePlace` at `apps/day/day.mjs:427-461` runs an all-pairs loop for up to 80 iterations, and `separate` at `:463-480` runs all pairs for up to 24 passes.
- `place()` calls `separate(nodes)` once for every expanded group at `apps/day/day.mjs:506-523`. The probe measured 808 ms for `forcePlace` alone and 252 ms for one `separate` pass at 2,000 synthetic nodes; dispatch time rises quadratically beyond that and is multiplied by the number of expanded groups.
- `renderMap()` then inserts one button per layout node (`apps/day/day.mjs:544-552`), and details renders every group item in the browsing trail (`:733`).

**Impact:** A valid but dense imported backup or a map with many expanded themes can block the main thread for seconds before any DOM work. With many expanded groups the UI can appear frozen. The List view already provides a scalable fallback, but the map path has no node cap or reduced-work mode.

**Recommendation:** Use a spatial grid or neighbor index for repulsion and separation, cap animated layout nodes and rendered expanded children, normalize loaded `expanded` to one theme, and fall back to an approximate layout or a "too many items for Map view" notice above a threshold. Add a synthetic large-map layout regression with a time or operation budget.

### 4. [Medium-Low, map corruption] Normalization reserves IDs inconsistently and resolves dropped group aliases before notes

**Evidence**

- `SAFE_MAP_ID` accepts `loose`, and `normalizeStoredMap` does not reject event ID `loose`. The unowned-event path at `apps/day/map-model.mjs:212-220` avoids the collision by creating group ID `loose-2`. UI code special-cases only exact `id==='loose'` at `apps/day/day.mjs:371-373`, `:692`, and `:1102`, so `loose-2` is treated as a normal theme: Merge themes appears, and it is eligible as a merge target.
- Note validation at `apps/day/map-model.mjs:196-199` checks `groupIds` (kept groups only), not `rawGroupIds`. A dropped overlap group ID can therefore be reused by a note, while `resolveRef` at `:232-236` checks `groupAlias` before the note's own ID. The probe showed the note's position and step target moved to the surviving group `g0`.
- The same alias-first order can rewrite links, hidden pairs, expanded entries, and positions for such a note.

**Impact:** Imported or repaired legacy maps can lose note positions and next-step targets, and the synthetic reading-list bucket can be merged or renamed as if it were a real research theme. Saves still pass `validSavedMap` because both `loose` and `loose-2`/`g1` are syntactically valid IDs.

**Recommendation:** Reject `loose` as an event ID in the UI normalizer and save validation, or reserve the synthetic ID in one shared rule used by every consumer. Reject note IDs that collide with any raw group ID (including dropped ones), or resolve kept note IDs before dropped-group aliases.

### 5. [Low-Medium, keyboard/IME] Enter handlers ignore composition and My maps can activate Delete

**Evidence**

- Only the Find input checks `!e.isComposing` (`apps/day/day.mjs:1194`). The map-name input handler at `:1195` and the note/rename textarea handler at `:1196` submit immediately on Enter, including the Enter that confirms an IME composition.
- The My maps search handler at `apps/day/day.mjs:340` also lacks an `isComposing` check and clicks the first `.entry button`.
- For an unavailable saved map, the first `.entry button` is its Delete control (`mini('forget',...)` at `apps/day/day.mjs:325-326`), not an open or recall action. For a readable map the first button is the open/recall button, but Enter with no results or with an unavailable first entry behaves differently.

**Impact:** Users typing with an IME can save a half-composed map name or note, or trigger a map action while confirming a composition. Pressing Enter in My maps while an unavailable map is first can open a delete confirmation instead of opening the best matching readable map. The Delete confirmation is safe-focused on Close, but the action is still unexpected and destructive in intent.

**Recommendation:** Ignore Enter while `e.isComposing` in every input handler, call `preventDefault`, and have the library Enter path target only open/recall/open-match buttons (for example, skip unavailable entries or the first readable result). Add source or DOM regressions for all four handlers.

### 6. [Low, usability] Opening Find a page lists 70 arbitrary items before any query

**Evidence**

- `search()` calls `matches()` immediately (`apps/day/day.mjs:828-833`). With an empty query, `findInMap` compares fields using `text.toLowerCase().includes('')` at `:838`, which is true for every nonempty field.
- The extracted-function probe returned 70 hits for an empty query on a 90-event state: first the group `Theme`, last `Title 68`.
- Because results are nonempty, the "No exact matches. Try searching by meaning." hint at `:854` never appears, while the meaning button is disabled; the dialog looks like an arbitrary 70-item dump.

**Impact:** Opening search shows unrelated steps, themes, notes, and pages instead of instructions or a blank start state. Users can mistake the list for ranked results, and keyboard users must tab through it.

**Recommendation:** Return no hits when `q` is empty and show a short prompt in `#matches`. Reuse that empty-query guard in library search too.

### 7. [Low] Save as next step can prefill a different question than the one shown

**Evidence**

- Details renders `recap.question` in the recap block (`apps/day/day.mjs:705`) and hides the separate `nextQuestion` block whenever `recap.question` exists (`:709`).
- The `questionStep` action at `apps/day/day.mjs:921` uses `group.nextQuestion.text` first, then `recap.question`.
- The merge probe produced and preserved both fields with different values: `nextQuestion.text` = `Hidden next question?`, `recap.question` = `Visible recap question?`. Merged themes can therefore show one question and prefill another.

**Impact:** Clicking "Save as next step" under the visible open question can save unrelated hidden text. Users may commit the wrong question without noticing, especially after merging two themes that both have question metadata.

**Recommendation:** Choose the same precedence as the renderer (`recap.question` when shown, otherwise `nextQuestion.text`), or render both fields separately with distinct actions. Add a regression for a group containing both fields.

### 8. [Low, usability] Merge themes appears when no merge target exists

**Evidence**

- The Merge themes control is shown when `state.groups.length > 1 && g.id !== 'loose'` (`apps/day/day.mjs:692`).
- The merge chooser filters out the current theme and `loose` (`apps/day/day.mjs:1102`). With one real theme plus the synthetic loose group, the probe showed the button predicate true and zero targets.

**Impact:** A map with one real theme and "Other pages" shows a Merge themes button that opens an empty "Combine with" dialog with only a Close control.

**Recommendation:** Show the button only when a mergeable target exists, using the same filter as the chooser, and show a short explanation if the only target is the reading-list bucket.

### 9. [Low, accessibility] Focus is still lost after several actions

**Evidence**

- Closing details from List, Insights, or Resume searches only `[data-node="..."]` (`apps/day/day.mjs:1075`). List/Resume items are rendered with `data-id` but no `data-node` (`item()` at `:618-620`), so focus falls back to the header view tab instead of the item that opened details.
- `case 'undo'` clears `previous` and redraws (`:1105-1108`). The focused Undo button disappears from `#actions`; `draw()` restores focus only for targets that still exist, and its fallback runs only when `before.where === 'main'` (`:414-419`), so focus drops to the document body.
- Accepting or dismissing a link (`:1099-1100`) removes the clicked panel button during redraw. Deleting a note (`:1101`) hides the panel; pressing Escape while linking clears `focus` at `:1095`, so cancel focuses the nav tab rather than the originating node.

**Impact:** Keyboard and screen-reader users lose their place after common actions. The Round 5 main-sheet focus work is intact, but these panel, list, and header paths still regress focus.

**Recommendation:** Restore focus to the triggering `.item[data-id]` or `.node` in any view; when a panel action's button disappears, focus the panel heading or the next logical control; keep the link-origin ID until cancel or completion; after Undo, focus the menu button or a stable header control.

### 10. [Low] Web save failures are reported as "map too large" and hide the real warning

**Evidence**

- `current()` reads `localStorage.getItem(key)` without a `try` (`apps/day/day.mjs:104-107`), unlike the guarded boot read (`:1330`).
- `save()` catches any storage failure and shows "Browser storage is full..." (`:134-141`), but `switchMap()` treats every `false` result as size overflow, calls `clearSaveProblem()`, and throws "This map is too large to save. Select fewer visits." (`:300-301`).
- If storage is unavailable or blocked, opening Paste links, a file, or even the built-in sample fails with the size message and the persistent warning is cleared before the error modal.

**Impact:** Users get the wrong cause and recovery guidance, especially on browsers where `localStorage` throws for quota, privacy, or policy reasons. The sample day cannot open even though it is tiny.

**Recommendation:** Have `save()` return a structured failure reason and show that reason without clearing the warning; wrap `current()` and direct `removeItem` calls; keep the sample available in memory when storage is unavailable or explain clearly that saving is disabled.

### 11. [Low, data safety] No unload guard exists while changes are unsaved

**Evidence**

- The save warning text explicitly tells users to download a copy before leaving (`apps/day/day.mjs:67-71`, `index.html` saveWarning alert). Extension saves are queued asynchronously (`apps/day/day.mjs:112-133`) and web saves can fail while the page continues to show the mutated map.
- A search of `apps/day/*` and `index.html` finds no `beforeunload`, `pagehide`, or `blur` handler.
- Closing or reloading the tab during a failed or pending save discards the unsaved edits without a browser prompt.

**Impact:** A user who sees "Your map is not saved" can still close the tab by accident and lose the latest changes. In the extension, closing immediately after an edit can race the background write before the failure warning appears.

**Recommendation:** Track dirty/pending/failed save state and add a `beforeunload` handler while it is true, clearing it after a confirmed save. Extend the check to extension save-chain state.

### 12. [Low] Third-finger touch lift leaves stale pinch state

**Evidence**

- A third touch is accepted into `touchPointers` and ignored for gesture setup (`apps/day/day.mjs:1221-1232`), while `pointermove` always uses the first two entries (`:1238-1248`).
- When one of the first two fingers lifts from a three-finger gesture, `drop()` deletes it but clears `pinch` only when `touchPointers.size < 2` (`:1262-1272`). With two fingers left, `pinch` still holds the old pair's distance, midpoint offset, and zoom.
- The next move computes zoom from the old `pinch.distance` against the new pair's distance, so the map can jump even before the remaining fingers move far.

**Impact:** Rare three-finger touches can cause an unexpected zoom or pan jump. Two-finger pinch and one-finger pan logic is otherwise intact.

**Recommendation:** Recompute pinch state whenever the set of active touch pointers changes, or ignore additional touches until all fingers lift. Add a pure gesture-state regression for 3-to-2 finger transitions.

## Verified clean areas

- Escaping is consistently applied to user text and attributes through `esc`, `btn`, `item`, `details`, and `renderVisits`; dynamic IDs in unescaped attributes are constrained by `SAFE_MAP_ID` or generated by the app. CSP in `index.html` stays restrictive, and citations use `rel="noreferrer noopener"` and HTTPS event URLs.
- The 25 UI checks pass. They cover normalized map repair, prototype-inherited ID rejection, own-property position lookups, pinned-node separation, link cleanup, last-usable-page protection, malformed library/home entries, normalized pending steps, history permission warnings, and normalized save validity.
- Round 5 fixes are present: main-sheet focus owner/closed-details guards, stale import error tokens for history/file dialogs, URL-only duplicate detection, locate persistence with undo, best-effort IndexedDB discard on map switch, touch remaining-finger pan, and normalized library titles/earliest times.
- Undo snapshots exist for `change()` actions and for node drag and pinch-start (`day.mjs:154-159`, `:1227`, `:1277`), and map switching clears previous state and pending review state.
- `reviewPlan` handles blocked rows and partial backups correctly, and the UI regression suite exercises the review plan and backup shape.
- `chromeVisits` permission cleanup, local-day clipping, warning behavior, and failure messages pass the current regression checks.

## Architectural and test weaknesses

- **One DOM-coupled module owns nearly all behavior.** `apps/day/day.mjs` is 1,351 lines and reads `document`, `location`, and `localStorage` at load. State transitions, persistence, dialogs, focus, layout, and gesture handling are interleaved, so races and focus regressions are hard to test without a browser.
- **Tests mostly check strings and pure models.** `eval/ui-regressions.mjs` contains 25 checks, many of them `script.includes(...)` assertions (for example around lines 378, 732, 745, and 775). It cannot fail for stale modal overwrite, IME handling, actual focus, layout scaling, or touch event ordering. `eval/keyboard.mjs` imports core analysis only and never dispatches a key event.
- **Multiple mutation paths bypass `change()`.** `expand` (`:1082`), `locate` (`:944-945`), node drag (`:1277`), pinch-start (`:1227`), undo (`:1105-1108`), and clear each call `save()` or `draw()` directly. That is the source of inconsistent undo, notification, and focus behavior.
- **`sources` and `captured` are write-only metadata.** The UI writes `state.sources` only for native captures (`:375-377`), sets a `captured` flag at boot/save (`:27`, `:1322`), and never reads either for behavior. `mapFile()` (`packages/core/map-file.mjs:96-102`) and `restoreMap()` omit `sources`, while `validSavedMap` and normalization accept it. The backup-shape probe confirmed the field is dropped.
- **State metadata is not refreshed consistently.** `save()` sets `state.updated` only once with `??=` (`:114`); archived copies override it with `Date.now()` (`:297`), while backups omit it. This makes timestamp behavior depend on the code path.
- **No scalable map rendering strategy.** Layout, edges, and browsing-trail buttons are rebuilt eagerly on every draw. There is no virtual list, node budget, or spatial index.

## Missed opportunities

- Drag-and-drop import on the welcome screen or file dialog is still absent; users must use the file picker or paste.
- The "+N more pages" map node is non-interactive (`pointer-events:none` in `day.css:70-71`) and only tells the user to open List. Making it open the List and focus that theme would save a step.
- The canvas `aria-label` only describes arrow-key panning and zoom buttons (`day.mjs:405`), while focused nodes use arrows to move and Shift-click links themes. The shortcut help is hidden in Map options, and zoom changes are not announced through a live region.
- Section rows show page counts and details but do not list or link the section's pages; options/facts are readable but not filterable.
- Library delete confirmation shows the raw saved name (`day.mjs:1011-1012`) while the library list shows the normalized title, so legacy maps can show two different names.
- `findInMap` searches events, steps, groups, notes, and research fields, but does not include the event `query` field directly when a legacy event lacks a matching title field.

## Unverified browser limits

- No Chromium or Chrome binary was available. Real DOM focus restoration, native dialog focus and top-layer behavior, IME composition, pointer and touch event ordering, drag-release click suppression, CSS layout at breakpoints, contrast, screen-reader announcements, and visual rendering were not executed.
- The cross-tab storage and chrome.storage races were confirmed from exact source paths and storage contracts, not by running two real browser tabs.
- Browser `localStorage` quota/policy failures and IndexedDB failure paths were not executed in a real browser.
- GitHub Actions and Node 20 were not run locally; this audit used Node v24.22.1.
