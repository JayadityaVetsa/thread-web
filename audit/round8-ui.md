# Thread Round 8 Workspace UI Audit

Scope: HEAD `494df61` on branch `freebuff/53da34a7453332e17f8f4e82`, 2026-12-29. This is a fresh, read-only audit of the workspace UI: `index.html`, `apps/day/day.mjs`, `apps/day/map-model.mjs`, `apps/day/day.css`, `apps/day/library.mjs`, `apps/day/history.mjs`, `apps/day/analysis.mjs`, `apps/day/sample.mjs`, `apps/day/icons.mjs`, `apps/web/projects.mjs`, `apps/web/projects.html`, `apps/web/projects.css`, `apps/shared/extension-ui.mjs`, and UI-facing contracts in `packages/core/map-file.mjs`, `packages/core/day.mjs`, `packages/core/capture.mjs`, `packages/core/limits.mjs`, and `apps/extension/store.mjs`. I inspected the current files directly and used isolated probes in `/tmp`; I did not rely on earlier audit reports as proof. Node is v24.22.1 and npm is 11.19.1. No Chromium or Chrome binary is installed.

Only `audit/round8-ui.md` was written. No source file was changed.

## Commands and probes run

| Check or probe | Observed result |
| --- | --- |
| `node scripts/check.mjs` | Exit 0. `check passed: 55 modules, 140 local imports, 11 HTML assets, 4 JSON files, 7 manifest assets, model assets OK`. |
| `node eval/ui-regressions.mjs` | Exit 0; `ui regressions passed`. |
| `node eval/keyboard.mjs` | Exit 0; `keyboard check passed; groups= 1`. It runs core grouping, not keyboard, focus, or DOM events. |
| `/tmp/r8-ui-probes.mjs` | Reproduced merge hidden self-key, expanded-note removal failure, option `ids` loss, connection event-target drop, interstitial-title restore failure. |
| `/tmp/r8-ui-probes2.mjs`, `/tmp/r8-ui-probes3.mjs` | Reproduced restored hidden duplicates plus one dismissal exceeding the hidden limit; confirmed `workspaceSaveProblem()` checks neither case. |
| `/tmp/r8-ui-probes4.mjs` | Simulated merge, delete page, delete page emptying a group, move page, remove note, and remove expanded note. Base/delete/move/merge-without-hidden-pair stayed valid, normalized, and restored. Expanded-note removal failed all three contracts. |
| `/tmp/r8-ui-probes5.mjs` | Confirmed `validSavedMap` accepts a connection target that is a note ID, while `restoreMap` rejects it. |
| Static source review | Read the UI modules, projects page, shared helper, CSS, and relevant map-file/store/day contracts, including line-level review of merge, delete, drag, hash, and restore paths. |

## Findings

### 1. [Medium, extension save failure / map invariant] Theme merge turns hidden link pairs into self pairs, and hidden keys have no cap or dedupe guard

**Evidence**

- `confirm()` remaps hidden link keys with no self-pair or duplicate check at `apps/day/day.mjs:888-890`:
  ```js
  const mapped=id=>id===b?a:id;
  ...
  state.hidden=state.hidden.map(k=>pairKey(...k.split(':').map(mapped)));
  ```
  A hidden pair between the two merged themes (`g1:g2`) becomes `g1:g1`. A pair from each theme to the same third item also becomes two identical keys.
- `validSavedMap` rejects self hidden pairs (`parts[0] === parts[1]`) at `apps/extension/store.mjs:469-475`, and `normalizeStoredMap` drops self pairs and deduplicates (`apps/day/map-model.mjs:443-451`). `workspaceSaveProblem` checks only event/group/note/link/step/source counts (`apps/day/map-model.mjs:23-31`), not hidden or expanded entries.
- Probe output for a valid map with `hidden: ['g1:g2']`:
  ```text
  beforeValid true, before ["g1:g2"], after ["g1:g1"], afterValid false
  day:save -> ok false, error "Invalid map."
  workspaceSaveProblem ""
  normalizeStoredMap(after).hidden []
  ```
- Hidden length also has no UI guard. `dismiss` does `state.hidden.push(id)` at `apps/day/day.mjs:1204`. `restoreMap` accepts 6,000 duplicate hidden keys and returns them without dedupe (probe: restored length 6,000, `validSavedMap(restored) === true`). Adding one dismissed link produces length 6,001: `validSavedMap` is false, `workspaceSaveProblem` is `""`, and `normalizeStoredMap` throws `This saved map has invalid hidden links. Download a copy or start fresh.`

**Impact:** In the extension, merging themes after a link between them was dismissed or suggested leaves an invalid map that `day:save` rejects with `Invalid map.`. The web save path writes it to `localStorage` because its save guard misses hidden entries; reload normalization silently drops the self key in the merge case. With an already-large restored hidden list, one more dismissal makes the saved web map fail on next boot and makes the extension reject saves.

**Recommendation:** In `confirm()`, map hidden keys through the merge map, drop self pairs, dedupe, and drop keys whose targets no longer exist. Apply a dedupe/limit check in `dismiss` and in the web save guard, or validate with one shared map contract before saving. Add regressions for a hidden pair across merged themes and for hidden overflow.

### 2. [Medium, data integrity / boot failure] Removing a note leaves a stale `expanded` target

**Evidence**

- `case 'remove'` at `apps/day/day.mjs:1203` filters notes, link endpoints, step targets, hidden keys, and positions, but never filters `state.expanded`.
- A note ID is accepted as an expanded target by every contract: `normalizeStoredMap` uses `resolveRef` (`apps/day/map-model.mjs:261-269`, including `noteIds`) and `unique(...).slice(0,1)` (`:454-463`); `validSavedMap` accepts any `knownTargets` ID at `apps/extension/store.mjs:482`; `restoreMap` maps expanded through `eventRef` after notes are registered (`packages/core/map-file.mjs:298`).
- Probe 2 with `notes: [{id:'n0'}]` and `expanded: ['n0']`:
  ```text
  validSavedMap(normalized) true
  restoredExpanded ["n0"], validSavedMap(restored) true
  after remove-note action (expanded unchanged ["n0"]) -> validSavedMap false
  workspaceSaveProblem ""
  normalizeStoredMap(after) -> "This saved map has invalid expanded themes. Download a copy or start fresh."
  ```
- Probe 4 round-trip on the same post-removal map also failed with `Invalid or incomplete Thread map. Open a complete Thread map backup.`

**Impact:** A valid saved or restored map with an expanded note opens normally and saves. After the user removes that note, the extension rejects saves with `Invalid map.`; the web guard writes the invalid map and the next reload lands on the boot recovery screen. A backup download/restore of that state also fails.

**Recommendation:** Filter `state.expanded` in the note-removal action (the page/group removal path already filters it at `apps/day/day.mjs:819`). Also decide whether expanded should be limited to group IDs across normalize, save validation, and restore, or whether all target types stay valid; add a regression that removes an expanded note.

### 3. [Medium, data loss on backup restore] Options with `ids` lose their page references on restore

**Evidence**

- `normalizeStoredMap` keeps both `sourceIds` and `ids` on options (`apps/day/map-model.mjs:344-371`), and `validSavedMap` accepts the `ids` field (`apps/extension/store.mjs:411-414`).
- `restoreMap` reads only `o.sourceIds` for object options (`packages/core/map-file.mjs:236-243`):
  ```js
  const out={id:text(o.id,...),title:text(o.title,...)};
  if(o.sourceIds!==undefined){out.sourceIds=usableVisits(o.sourceIds,events.length);...}
  return [out];
  ```
- Probe 3:
  ```text
  normalized option {"id":"o1","title":"Choice","ids":["v0","v1"]}, validSavedMap true
  restored option {"id":"o1","title":"Choice"}
  lost true
  ```
- The workspace renders option citations with `citations(o.sourceIds??o.ids??[])` at `apps/day/day.mjs:784`, so those citations disappear after restoring the map's own complete backup.

**Impact:** A complete backup does not round-trip option evidence that uses the accepted `ids` shape (legacy normalized maps and merged options can have it). Restored maps lose option citations silently.

**Recommendation:** Make `restoreMap` read both `ids` and `sourceIds` for options (and keep the same shape policy as sections/facts), or normalize all option shapes to one canonical field before save/backup. Add round-trip regressions for an `ids`-only option and a `sourceIds` option.

### 4. [Low-Medium, cross-contract mismatch] Connection targets are inconsistent across save, restore, and normalization

**Evidence**

- `validSavedMap` allows `recap.connections[].other` to reference any known target, including usable events and notes (`apps/extension/store.mjs:445`, `knownTargets` at `:377`).
- `restoreMap` accepts an event target (probe: restored `other: "v1"`, `validSavedMap(restored) === true`) but rejects a note target because notes are remembered after groups are mapped (probe 5: `validSavedMap(raw) === true`, `restoreMap` throws `Invalid or incomplete Thread map. Open a complete Thread map backup.`).
- `normalizeStoredMap` calls `resolveGroupRef` for `item.other` (`apps/day/map-model.mjs:270-275, 407-409`), which accepts only group IDs. Probe 4: a saved map with `other: "v1"` normalized to `[{text:"See B"}]`; `other` was dropped on load. A restored map shows the target until reload, then loses it.
- The details renderer supports any node target: `const other=isRecordValue(c)&&typeof c.other==='string'&&node(c.other)?c.other:''` (`apps/day/day.mjs:761`).

**Impact:** A restored connection's Open button targets a page, then disappears after the next load because normalization removes it. A backup whose connection targets a note saves as valid but cannot be restored. The three map contracts disagree.

**Recommendation:** Define one target rule. Either restrict connection targets to themes in `validSavedMap`/`restoreMap`/normalization, or accept pages and notes consistently by resolving with `resolveRef` and registering note IDs before groups in `restoreMap`. Add cross-contract tests for group, event, and note targets.

### 5. [Medium-Low, backup restore failure] A valid saved map with an interstitial-looking usable title fails its own backup restore

**Evidence**

- `readDay` classifies a row as failed when its title matches `isInterstitial` even if the saved map marked it usable (`packages/core/day.mjs:30`):
  ```js
  const challenge=row.failed===true||isInterstitial(sourceTitle);
  ```
- `restoreMap` requires the backup `failed` flag to match the freshly read witness flag (`packages/core/map-file.mjs:138`).
- Probe 5 used a map accepted by `validSavedMap` and `normalizeStoredMap` with usable page `{pageTitle:'Access denied', reopenUrl:'https://example.org/a'}` plus one normal page. After `mapFile` and `readDay`:
  ```text
  rawValid true
  rereadFailed [["v0",true,"a"],["v1",false,"Normal"]], skipped 0
  restoreMap -> "Invalid or incomplete Thread map. Open a complete Thread map backup."
  ```
- In the review dialog, this usable row is counted as a blocked page. If it is the only row, `reviewPlan` offers no Restore button; with another usable row, the Restore button leads to a `Could not restore this map` error.

**Impact:** A map that passes save validation and normalization can download a complete backup that cannot be restored by its own app. Legacy maps or maps created before the interstitial title list changed can contain a normal URL with such a title.

**Recommendation:** Do not reclassify an explicit backup `failed: false` row from its title alone during restore, or reconcile title-derived failures separately from stored `failed` markers. Add a backup round-trip test with titles such as `Access denied` and `Page not found`.

### 6. [Low-Medium, draft loss / state] Hash-triggered imports ignore open dialogs and loading state

**Evidence**

- `handleHash` strips the hash and then calls `act('captured')` or `act('sample')` without checking `dialog.open`, `loading`, or an open draft (`apps/day/day.mjs:1424-1436`).
- `act()` returns early whenever `loading` is true (`apps/day/day.mjs:994`: `if(loading){if(op==='close')dialog.close();return}`). Because the hash was already removed, the import is silently skipped.
- When a dialog is open, `act('captured')` eventually calls `preview()`, whose `modal('Review visits', ...)` replaces the open dialog content. `act('sample')` similarly opens `Mapping your day`. A typed draft in an open dialog is discarded.
- `openPage` reuses an existing index tab and updates its URL to the target hash (`apps/shared/extension-ui.mjs:10-37`); `apps/web/projects.mjs:244` and `apps/extension/popup.js:101` call `openPage('index.html#captured')`. The existing workspace listens to `hashchange` (`apps/day/day.mjs:1436`).

**Impact:** If another index tab has an unsaved note, step, rename, or paste dialog open, clicking **Map saved visits** in Projects or the popup can trigger `#captured` in that tab and replace or discard the draft. If that tab is running analysis, the import does nothing after the hash is cleared.

**Recommendation:** In `handleHash`, if a dialog is open or `loading` is true, keep the hash for retry or show an explicit prompt/conflict instead of replacing the dialog; alternatively make `openPage` reload or avoid hash navigation in a tab with a draft. Verify with a DOM/tab harness.

### 7. [Low-Medium, map interaction] Dragging a theme with an expanded branch leaves child nodes behind until the next redraw

**Evidence**

- During pointermove, only the dragged entry is updated (`apps/day/day.mjs:1376-1379`):
  ```js
  p.x=sx+dx/zoom;p.y=sy+dy/zoom;
  el.style.left=p.x+'px';el.style.top=p.y+'px';
  for(const refresh of redrawEdges.get(p.id)??[])refresh();
  ```
- Expanded child positions are derived from the theme position only when `place()` runs (`apps/day/day.mjs:593-596`: `const x=pinned?pinned.x:gp.x+...; const y=pinned?pinned.y:gp.y+...`).
- On drop, the handler saves the dragged position and refreshes only actions (`apps/day/day.mjs:1395-1397`: `previous=structuredClone(state);state.positions[p.id]={x:p.x,y:p.y};save();views();`). It does not update child node positions or call `draw()`.
- The branch edge refresh in `edges()` uses the mutated theme point and the unchanged child point, so the line stretches toward the old child location. Keyboard movement uses `change()`, which calls `draw()` and moves children with the theme, so the two paths differ.

**Impact:** While dragging a theme that has an expanded branch, unpinned child page nodes stay at their old coordinates and branch lines stretch; after dropping, the detached layout remains until another draw (view switch, resize, fit, or a state change that redraws). Pinned children are expected to stay fixed; unpinned children should follow the theme. This was verified by source tracing, not by a browser render.

**Recommendation:** When dragging a theme, move its unpinned expanded children (layout entries and DOM nodes) and refresh their edges, or recompute placement on drop while preserving the drop position. Add a geometry/DOM regression with an expanded theme.

## Verified clean areas

- Escaping is consistently applied to user text and attributes through `esc`, `btn`, `item`, `details`, `renderVisits`, `citations`, and Projects `escapeHTML`; dynamic IDs are constrained to `SAFE_MAP_ID` or generated UUIDs. `index.html` keeps a restrictive CSP with no remote script/style origins.
- The merge path correctly merges sections, facts, options, recaps, questions, and connections; remaps steps, links, positions, and other-theme connections; and blocked-row cleanup is covered by existing checks in the simulated cases that do not hit Findings 1 or 2.
- `detach` for page removal and note removal (without an expanded note) cleaned research references, links, hidden keys, positions, and steps in the probe suite; normalized, saved, and restored maps remained valid.
- Save/revision serialization, stale-dialog tokens and `wasOpen` checks, the persistent save warning with retry/backup, `beforeunload`, `reviewPlan` blocked-row handling, IndexedDB-tolerant web erase, and limits for events, notes, groups, links, and steps are present and behaved as documented in the inspected paths.
- `node scripts/check.mjs`, `node eval/ui-regressions.mjs`, and `node eval/keyboard.mjs` all exited 0. The keyboard script does not exercise real keyboard input.

## Architectural and test weaknesses

- **The workspace remains one 1,476-line DOM-coupled module.** `apps/day/day.mjs` mixes storage, dialogs, focus, gestures, layout, and mutation cleanup, so each action has its own manual reference cleanup; Finding 2 is a direct result of that and Finding 1 is a missing normalization step in one mutation.
- **UI tests are mostly source-string assertions.** `eval/ui-regressions.mjs` uses many `readFileSync`/`.includes()` checks and pure model probes; it does not run DOM events, dialogs, drag, focus, or rendering. `eval/keyboard.mjs` is a core grouping scenario, not a keyboard test.
- **The web save guard is only a shallow count check.** `workspaceSaveProblem` does not see self/over-limit hidden keys or stale expanded references; the web save path writes `JSON.stringify(state)` without the shared `validSavedMap` contract. That allows invalid maps to be stored and fail on the next boot.
- **Normalization, restore, and save validation still disagree on nested fields.** Options `ids`, connection targets, and title-derived interstitial classification show the same field accepted in one contract and dropped or rejected in another.
- **No DOM/browser harness exists** for drag, expanded-branch layout, hash navigation, modal focus, touch, or tab reuse. Findings 6 and 7 are supported by source paths and are not visually reproduced.

## Missed opportunities

- Add one shared map mutation/save validation step for the web app (or validate the snapshot before writing) so any mutation that produces an invalid map is caught before storage.
- Add round-trip contract tests for option `ids`, connection targets to groups/pages/notes, hidden key remapping/dedupe, and interstitial-like titles on usable backup rows.
- Add a DOM smoke harness for dialog/draft state during hash navigation, drag of an expanded theme, focus return after dialogs/panels, and touch pointer sequences.
- Consider limiting `expanded` to group IDs across all contracts; the UI only expands groups, while all three contracts currently accept other target types.
- Correct the static narrow-screen hint geometry: at `max-width: 680px`, `.panTip` is `position:absolute; left:calc(100% + 12px); white-space:nowrap` while the caption is capped at `calc(100% - 145px)` inside an overflow-hidden map (`apps/day/day.css:208-209`). Long dense-hint text or a long map name may clip on narrow screens; this needs a browser render to confirm.

## Unverified limits

- No Chromium or Chrome binary is available. Real rendering, responsive layout, CSS clipping, focus rings, contrast, screen-reader output, native dialog behavior, keyboard navigation, IME composition, pointer/touch ordering, drag-release click suppression, hash navigation via `tabs.update`, and visual pinch/pan were not executed.
- Findings 6 and 7 and the narrow-screen CSS note were checked by source inspection only; no browser or DOM event was run.
- I did not run `npm test`, `eval/release.mjs`, `package-extension.mjs`, `eval/runner.mjs`, `eval/runner-heldout.mjs`, or `eval/perf.mjs`; no repository-writing command was run. Only `/tmp` probes and the three read-only Node commands above were run.
- GitHub Actions and Node 20 were not run locally. Local probes used Node 24.22.1 and npm 11.19.1.
