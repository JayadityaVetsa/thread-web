# Thread Round 5 Workspace UI Audit

Scope: HEAD `7aba1b9` on branch `freebuff/53da34a7453332e17f8f4e82`. This is a fresh, read-only audit of the workspace UI: `apps/day/*`, `index.html`, `eval/ui-regressions.mjs`, and `eval/keyboard.mjs`. I did not edit product or test files. The only repository file written is this report. Node is v24.22.1 and npm is 11.19.1. No Chromium or Chrome binary is installed, so browser rendering and real DOM interaction were not executed.

## Checks run

| Check | Observed result |
| --- | --- |
| `node eval/ui-regressions.mjs` | Exit 0. 21 checks passed, 0 failed; `ui regressions passed`. |
| `node eval/keyboard.mjs` | Exit 0; `keyboard check passed; groups= 1`. |
| Pure map probes | Checked reserved-key IDs, pinned-node separation, link merge ordering, URL-only duplicate detection, stored-map titles, normalization round-trips, and library normalization cost. Results are included below. |

## Findings

### 1. [High] Legal map IDs that match `Object.prototype` keys break the map layout and zoom

`SAFE_MAP_ID` is `/^[-a-zA-Z0-9]{1,80}$/` (`packages/core/limits.mjs:47`), so IDs such as `constructor`, `toString`, `valueOf`, and `hasOwnProperty` are valid. `normalizeStoredMap` accepts them and `validSavedMap` and `storedMapInfo` treat them as valid and readable.

The layout reads `state.positions[g.id]`, `state.positions[n.id]`, and `state.positions[id]` on a normal object (`apps/day/day.mjs:465`, `:469`, `:511`). For an ID that matches an inherited property, no own position is needed: the lookup returns a truthy inherited value. Probe:

```text
normalizeStoredMap group id "constructor", positions {}
validSavedMap: true
storedMapInfo.readable: true
Object.hasOwn(map.positions, 'constructor'): false
map.positions['constructor']: function Object(), .x: undefined
Math.min(undefined, 0): NaN
```

`place()` therefore marks the node `pinned: true` with `x` and `y` undefined. `renderMap()` writes `left:undefinedpx;top:undefinedpx` (`day.mjs:532`), edge math becomes `NaN`, and `fitMap()` computes a `NaN` zoom and translation (`day.mjs:578-587`). The result is a broken map view for a valid imported backup whose group, note, or expanded-child ID is a reserved property name. `cleanPositions` is also a plain `{}` (`map-model.mjs:408-421`). Use `Object.hasOwn` or a null-prototype positions object (or reject reserved IDs in the shared ID rule) and add a regression.

### 2. [Medium] Expanding a branch can move a pinned node when two pinned nodes overlap

The comment says pinned items stay where the user put them (`day.mjs:406-407`). `forcePlace` and the expanded-box collision loop skip pinned nodes, but `separate()` does not check whether both nodes are pinned:

```js
const shareA=a.pinned?0:b.pinned?1:.5,shareB=1-shareA;
```

When both `a.pinned` and `b.pinned` are true, `shareA` is 0 and `shareB` is 1, so the later node `b` is moved. Probe of the exact loop with two pinned 250x84 nodes at `(0,0)` and `(100,0)`:

```text
[ { x: 0, y: 0, pinned: true }, { x: 100, y: 112, pinned: true } ]
```

`separate(nodes)` runs after every expanded branch box adjustment (`day.mjs:502`), and the moved layout coordinate is drawn instead of the stored `state.positions` value. The pinned item visibly jumps. Add an early `if (a.pinned && b.pinned) continue;` and a regression.

### 3. [Medium] `switchMap()` can save a new map and then throw before updating the page when IndexedDB cleanup fails

In the web build, `switchMap()` archives the old map, assigns `state = next`, calls `save()` (which writes `localStorage`), and only then awaits `discard(state.uid)` before clearing `pending`, closing the dialog, and calling `draw(true)` (`apps/day/day.mjs:280-291`):

```js
const last=state;state=next;
if(!save()){...}
if(!ext)await discard(state.uid);
pending=null;...;dialog.close();...;draw(true);
```

`discard()` uses IndexedDB (`apps/day/library.mjs:37-44`). If it rejects after `save()` succeeds, the exception skips all UI cleanup and drawing. The new map is already in `localStorage` and `state` points at it, but the old screen and open dialog remain; the click handler shows an error modal (`day.mjs:1133-1137`). When there was no previous state (for example, Paste links or Sample day from home), `switchMap()` still calls `discard(newUid)`, so a browser where IndexedDB is unavailable or temporarily failing saves the new map and then always fails to open it. The home screen catches library read errors (`day.mjs:184-190`), so this is an inconsistent fallback. Make the cleanup best-effort or perform it after the UI switch, and draw/close the dialog once `save()` succeeds.

### 4. [Medium] Keyboard focus is lost after actions that redraw the Resume or List sheet

`draw()` only remembers and restores focus for controls inside `#views`, `#actions`, and `aside` (`day.mjs:383-384`, `:400-401`). Actions inside the main `.sheet` are not tracked. `change()` calls `draw()` after mutating state (`day.mjs:135-138`). A keyboard user who activates "Mark done", "Reopen", or "Delete step" in the Resume sheet (`resumeView` buttons at `day.mjs:626`, `:632-633`; handlers at `:914-920`) has `main.innerHTML` replaced (`day.mjs:398`), so focus drops to the document body. The user must tab from the header again to continue. The same applies to other main-sheet controls after redraw. Preserve focus by a stable action key (`data-op` plus index/target) for main content too, or keep the focused element alive.

### 5. [Medium] Going to a page from Resume/My maps expands its branch in memory but does not save that state

`case 'locate'` sets `state.expanded = [owner.id]` and immediately calls `draw(true)` (`day.mjs:921-929`). It never calls `save()` (or `change()`), unlike the explicit Expand action, which calls `save()` at `day.mjs:1052-1054`. Reloading after "Show on map" restores the old collapsed/expanded layout because localStorage or extension storage still has the previous `expanded` array. This also bypasses the undo/notice path and discards other expanded branches without persistence. Save the expanded state and include it in undo if that is the intended behavior.

### 6. [Medium] Stale asynchronous import errors can reopen an error modal after the user closes the dialog

`case 'readHistory'` awaits `chromeVisits(...)`, then checks the dialog token only on the success path (`day.mjs:1000-1009`). If the user closes the "Reading visits" dialog while the promise is pending and the promise later rejects (permission denied, Chrome history error, or more than 5,000 URLs), `act('readHistory')` rejects and the document click catch unconditionally calls `fail()` (`day.mjs:1133-1137`). The user sees a new "Could not import visits" modal after already dismissing the import.

The file picker has the same pattern: `#file.onchange` checks the dialog token after `await file.text()` and `await importSettings()`, but its catch calls `fail()` with no token or dialog check (`day.mjs:1150-1161`). A parse/read error after the user closes "Open a day" reopens a modal. Guard rejection handling with the captured `dialogToken` and `dialog.open`, and suppress errors from canceled dialogs.

### 7. [Low-Medium] Required modal fields silently ignore clicks instead of showing validation feedback

Several primary actions return silently when a required field is empty:

- Merge: `if(!titleOverride||!goal)return;` (`day.mjs:790-791`).
- Move to a new theme: `if(!id&&!text)return;` (`day.mjs:960-961`).
- Add note/word/rename text: `if(!value)return;` (`day.mjs:752-753`).
- Name map: `if(!value)return;` (`day.mjs:985-986`).

The primary button stays enabled, nothing is announced, and focus does not move to the invalid field. Only the next-step editor calls `reportValidity()` (`day.mjs:905`). Disable the primary action until valid or set a validation message and focus the field.

### 8. [Low-Medium] "My maps" normalization cost grows on every search keystroke

`storedMapInfo()` calls `normalizeStoredMap()` (`map-model.mjs:40-52`), and `showLibrary()` then calls `normalizeStoredMap(m)` a second time for every readable map on every `render()` (`day.mjs:305-313`). `input.oninput = render` (`day.mjs:325`), so each keystroke synchronously normalizes every saved map and runs `findInMap` over it. Home also calls `storedMapInfo()` for every map in the filter and then again for the recent map (`day.mjs:184-188`).

Probe of the pure path (40 maps, each 500 events/40 themes): 39-63 ms per render before DOM work or search matching. With 40 maps of 2,000 events: about 197.5 ms per render on this Node host. That is visible input lag on slower devices and can freeze the dialog for larger libraries. Cache normalized summaries on load or normalize once per library open instead of on every keystroke.

### 9. [Low] Pasted-link duplicate checking ignores existing events that only have `url`

`preview()` builds the existing-address set with `state.events.map(e => e.reopenUrl)` (`day.mjs:218-224`). URL-only events are supported by normalization, validation, backup restore, and `isLastUsablePage` (`map-model.mjs:101-113`, `:520-526`; `eval/ui-regressions.mjs:254-260`), so a legacy event can have `url` and no `reopenUrl`. Probe:

```text
normalized event: url=https://example.org/a, reopenUrl=undefined
duplicate detected by preview set: false
```

Pasting `https://example.org/a` into that map adds a duplicate instead of marking it unchecked. Use the existing `eventUrl(e)` helper (`reopenUrl || url`) for the seen set and for the new events.

### 10. [Low] Touch pinch leaves the remaining finger unable to pan, and pinch-start commits a drag without an undo snapshot

When a second touch starts during a drag, the code saves the dragged node's position and sets `drag = null` (`day.mjs:1193-1200`). When one finger lifts from a pinch, `pinch` is cleared (`day.mjs:1233-1236`), but no new pointerdown occurs for the remaining finger, so its pointermove events never create a pan drag until the user lifts and touches again. The pinch-start `save()` also writes `state.positions[drag.p.id]` without setting `previous = structuredClone(state)` or updating the views/undo button, unlike `drop()` (`day.mjs:1240`). Mobile users lose a pan gesture after zooming and can lose undo for a node drag interrupted by a pinch.

### 11. [Low] Library summary uses raw title and first array event instead of normalized data

`storedMapInfo()` computes `title: mapDisplayName(map)` from the raw record (`map-model.mjs:48`), while opening the record shows the normalized group list. `normalizeStoredMap` can drop a theme that owns only failed rows (`map-model.mjs:122-157`). Probe:

```text
raw groups: [bad -> only failed row, "Dropped"], [g1 -> usable row, "Real"]
storedMapInfo(raw).title: "Dropped"
opened map title: "Real"
```

The library/continue card can show a different name from the opened map. `firstTime` also uses `events[0].time` (`map-model.mjs:50`) even though normalization preserves legacy event order instead of sorting by time, so the displayed visit date can be the last visit. Derive the summary title and first time from normalized data (and use the earliest time).

## Architectural weaknesses and missed opportunities

- **The workspace is one DOM-coupled module.** Almost all stateful behavior lives in `apps/day/day.mjs` (1,302 lines), which reads `document` at module load. There is no DOM test harness. `eval/ui-regressions.mjs` mostly tests `map-model.mjs` plus static string matches on `day.mjs` source (for example `eval/ui-regressions.mjs:378-391`, `:619-639`, `:702-706`), so focus loss, stale dialogs, merged state, touch gestures, and save ordering cannot fail a regression test today.
- **`eval/keyboard.mjs` does not test keyboard behavior.** It imports core analysis and asserts that one desktop-keyboard scenario groups one theme and leaves Sourdough loose (`eval/keyboard.mjs:6-20`). It does not dispatch a key event, open a dialog, move focus, pan, zoom, or exercise undo. Its passing result says nothing about the workspace shortcuts or accessibility.
- **State changes bypass the mutation path.** `change()` is the only path that snapshots undo, saves, redraws, and notifies. `expand`, `locate`, pointer drag, pinch-start, and direct `save()` calls modify state outside it. That causes the missing save/undo/notice behavior above and makes future changes easy to break. A single `mutate(fn, {save, undo, message})` path or a small pure state transition layer would remove this class of bug.
- **No drag-and-drop import or quick paste on welcome from a file drop.** Missed usability opportunity, not a correctness bug.

## Verified working areas

- Pure UI model checks pass: normalization, save validation, backup restore, legacy research metadata, merge remapping, last usable page guard, malformed library entries, and normalized pending steps (21/21 checks).
- User-controlled text and URLs are escaped before HTML insertion in visible panels, dialogs, toasts, citations, and list items; map IDs are restricted to a safe character set (aside from the prototype-key issue above).
- Destructive dialogs avoid focusing the destructive primary button (`day.mjs:49-50`), native `<dialog>` provides modal focus containment, and Escape closes/cancels dialogs except when stale.
- `index.html` sets a restrictive CSP (no remote scripts, connect-src self, frame/form restrictions) and the console has no external asset dependencies.
- Link deduplication during merge keeps the user link when a kept link and a suggested link collapse to the same pair; the sort order puts `user:true` last so the `Map` keeps it. This was probed and is not a defect.

## Unverified

- Real rendering, responsive layout, CSS specificity, focus rings, contrast, touch pinch/pan, drag gestures, screen-reader announcements, and actual keyboard navigation were not executed because no browser/Chromium is installed. The findings above come from source reading and pure Node probes; they are not visual or browser-runtime confirmations.
- Browser storage quota behavior, real IndexedDB failure paths, localStorage cross-tab events, and Chrome extension storage timing were not executed in a real browser.
- No GitHub Actions/Node 20 run was made locally.
