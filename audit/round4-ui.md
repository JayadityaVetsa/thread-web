# Thread Round 4 Independent UI Audit

Scope: HEAD `e120542` on branch `freebuff/53da34a7453332e17f8f4e82`. This was a read-only audit of the workspace UI: `apps/day/*`, `index.html`, `eval/ui-regressions.mjs`, and `eval/keyboard.mjs`. I did not read or rely on earlier audit reports. I did not edit product or test files. Node is v24.22.1 and npm is 11.19.1. No Chromium or Chrome binary is installed, so browser rendering and real DOM interaction were not executed.

## Commands and observed results

| Check | Observed result |
| --- | --- |
| `node eval/ui-regressions.mjs` | Exit 0. All 13 checks passed; `ui regressions passed`. |
| `node eval/keyboard.mjs` | Exit 0; `keyboard check passed; groups= 1`. |
| Merge connection probe | `validSavedMap` returned `true`; `restoreMap` failed with `Invalid or incomplete Thread map. Open a complete Thread map backup.`; `normalizeStoredMap` then removed the stale `other` field. |
| Overlong metadata probe | `normalizeStoredMap` accepted; `validSavedMap` returned `true`; `restoreMap` failed with the same invalid-map error. |
| ID collision probe | `validSavedMap` accepted a note ID equal to a group ID; `restoreMap` failed. |
| Unsafe ID probe | `normalizeStoredMap` accepted `x" onmouseover="alert(1)` as an event ID; `validSavedMap` returned `true`. |
| Recap question probe | Merging two themes with only `recap.question` produced `nextQuestion: undefined` and kept `recap.question`. |
| Keyboard comparison probe | Core analysis produced a group with `options: 3` and `sections: 2` on the sample keyboard scenario. |

## Findings

### 1. [High] Merging themes leaves other themes pointing at the removed theme, so backup restore fails

`confirm()` maps steps, hidden link keys, links, expanded themes, and positions after removing theme `b` (`apps/day/day.mjs:770-781`). It does not update `recap.connections[].other` in other themes. Backup restore requires every `other` to resolve to an existing theme (`packages/core/map-file.mjs:150-158`, `ref(c.other)`).

A pure probe built themes `g1`, `g2`, and `g3`. `g3.recap.connections` had `other: 'g2'`. After merging `g1` and `g2` with `mergeThemeRecords`, `validSavedMap` returned `true`, but `mapFile` plus `restoreMap` failed. `normalizeStoredMap` then silently deleted `other` from `g3` (`apps/day/map-model.mjs:246-249`), so the relationship target disappears on the next load.

Recommended fix: map every remaining theme's `recap.connections[].other` from `b` to `a`, drop connections that become self-links, and add a regression that saves and restores a map after a three-theme merge.

### 2. [Medium] Deleting the only usable page when failed rows exist leaves an invalid map

`deletePage` checks only total event count: `if(state.events.length===1)return act('erase')` (`apps/day/day.mjs:949-952`). A valid backup can hold one usable page plus failed rows. Deleting the usable page leaves `state.events` with only failed rows; `detach` removes the now-empty theme (`apps/day/day.mjs:693-700`).

The resulting state has `groups: []`. `validSavedMap` rejects it (`apps/extension/store.mjs:244`), `normalizeStoredMap` refuses it on the next boot, and the current map view has no nodes. On the web build, local save does not run the extension validator, so the invalid map can be written to `localStorage` and trigger the boot error on reload. On the extension, the save warning appears, but `draw()` still runs with an empty layout.

Recommended fix: count usable pages, not all rows. Block removal or ask to erase the map when no usable page would remain.

### 3. [Medium] Page titles cannot be renamed from the workspace

Page titles support `titleOverride` throughout the model: `name()` reads it (`apps/day/day.mjs:33`), search uses `searchTitle`, map backup preserves it, and `readDay` restores it. The details toolbar shows the Edit button only when `!e`, where `e` is the event (`apps/day/day.mjs:662`). Themes and notes get an Edit button; pages and searches do not. No other UI action sets `titleOverride` for events.

Recommended fix: show the Edit control for events as well, or remove the unsupported override path and test expectations. The existing `titleOverride` support suggests page rename was intended.

### 4. [Medium] Comparison options are stored but never shown, and facts are hidden without a top-level goal

Core analysis and backup restore keep comparison options. The keyboard probe returns a group with three options. `apps/day/day.mjs` never renders `g.options` or `recap.options` in the details panel, list, search, or insights (`rg` finds no display use). The details panel renders goals, facts, recap fields, sections, and links only (`apps/day/day.mjs:667-690`). This hides one of the main research results, such as the keyboard comparison choices.

Also, `facts` and `sources` render only inside `(g?.goal ? ... : '')` (`apps/day/day.mjs:687`). A normalized map with facts and no top-level goal keeps both fields but shows neither in details.

Search has a related gap: `findInMap` searches titles, addresses, descriptions, `g.goal`, section titles, and recap goal/status/question, but not facts, section details, recap findings, connections, or options (`apps/day/day.mjs:790-803`).

Recommended fix: show options with their source links; render facts and sources independently of a top-level goal; include these research fields in map search.

### 5. [Medium] "Save as next step" loses the displayed recap question

The details panel shows a "Save as next step" button for `recap.question` (`apps/day/day.mjs:671`). The `questionStep` action prefills the editor only from `group(id)?.nextQuestion?.text` (`apps/day/day.mjs:877`). Merging two themes that have `recap.question` but no `nextQuestion` keeps `recap.question` and leaves `nextQuestion` undefined. Clicking the button then opens an empty step editor instead of the question the user clicked.

Recommended fix: use `group(id)?.nextQuestion?.text || group(id)?.recap?.question || ''`, and add a pure/model regression for merge plus normalized maps with only `recap.question`.

### 6. [Medium] Saved visits and JSON history imports review only the newest day by default

`preview()` defaults `all` to false and sets `first = all ? dates[0] : dates.at(-1)` (`apps/day/day.mjs:208-215`). The date inputs use `first` for From and `dates.at(-1)` for Through (`apps/day/day.mjs:227`), so a multi-day file shows only its newest day when the review dialog opens.

Chrome history import passes `all=true` (`apps/day/day.mjs:985`). Extension "Use saved visits" passes `all=false` (`apps/day/day.mjs:992`), and non-backup JSON files pass `all=false` (`apps/day/day.mjs:1136`). Older saved visits are silently outside the selected range until the user changes From. The dialog does not say that older days are hidden.

Recommended fix: pass all days by default for saved visits and history JSON files, or show the full range with a clear notice that the current selection is only the newest day.

### 7. [Medium, static CSS] Selected or hovered hub nodes get white text on a white background

The hub rule sets blue background and white text (`apps/day/day.css:63`). The selected/hovered rule comes later, has equal specificity for `.node.hub.selected` versus `.node.selected`, and sets `background:white` (`apps/day/day.css:65`). The hub text and icon color rules remain white (`apps/day/day.css:64`). A selected or hovered hub therefore gets a white background with white text and icon. This is deterministic from the cascade, but I did not view it in a browser.

Recommended fix: add `.node.hub.selected,.node.hub:hover` after the selected/hover rule, or exclude hubs from the white hover background. Check contrast in a real browser.

### 8. [Medium] Normalization and save validation still accept maps that backup restore rejects

The round-3 limits cover list lengths, but not nested text lengths. `normalizeStoredMap` keeps fact text, section title/detail, next-question text, recap text, and connection text without slicing (`apps/day/map-model.mjs:148-165`, `apps/day/map-model.mjs:213-256`). `validSavedMap` checks only list array lengths and a few group fields (`apps/extension/store.mjs:253-262`). Backup restore enforces `text(fact,1500)`, `text(section title,300)`, `text(section detail,1000)`, `text(nextQuestion,600)`, `text(recap,1200)`, and `text(connection,1000)` (`packages/core/map-file.mjs:119-166`).

The probe set overlong values on all these fields. `normalizeStoredMap` accepted the map, `validSavedMap` returned true, and `restoreMap` failed with `Invalid or incomplete Thread map`. A legacy or imported local map can therefore be saved and then fail its own backup restore.

`validSavedMap` also accepts a note ID equal to a group ID (`apps/extension/store.mjs:272-286`), while `restoreMap` rejects duplicate original IDs across themes, visits, and notes. `normalizeStoredMap` rejects that collision (`apps/day/map-model.mjs:95`), so the validator and normalizer disagree. The probe confirmed `validSavedMap: true` and restore failure.

Recommended fix: slice nested text to the backup limits in normalization, validate nested text types and lengths plus cross-type ID uniqueness in `validSavedMap`, and add a round-trip regression for both. Keep the shared limits in one module so restore and save cannot drift.

### 9. [Low, security hardening] Unsafe IDs are accepted and inserted into HTML attributes without escaping

`normalizeStoredMap` and `validSavedMap` accept any nonempty ID string up to 100 characters. `day.mjs` inserts IDs directly into `data-visit`, `data-id`, and `data-node` attributes (`apps/day/day.mjs:261`, `apps/day/day.mjs:522`, `apps/day/day.mjs:590`, and the close selector at `apps/day/day.mjs:1022`). The probe accepted an event ID containing a quote and an event handler string. Backup restore remaps IDs to safe short IDs, so the main exposure is corrupted or hand-edited local storage, IndexedDB maps, or direct extension save messages. This is still a cheap hardening gap.

Recommended fix: restrict event, group, note, and link IDs to a safe pattern such as `^[-a-zA-Z0-9]{1,80}$` in both normalization and validation, and escape IDs in attributes as defense in depth.

### 10. [Low] The library and home continue card assume every stored map has a valid events array

`showLibrary` reads `m.events[0].time` and `m.events.length` while rendering every IndexedDB entry (`apps/day/day.mjs:303-312`). The home continue card reads `recent.events.length` (`apps/day/day.mjs:184-189`). `library()` returns raw stored records; `normalizeStoredMap` runs only after the user opens a map. One corrupted or legacy entry in IndexedDB can crash the library dialog before the user can select or delete it. The home promise catches the error silently, so the continue card simply disappears.

Recommended fix: validate summaries with a small safe reader, count events with `Array.isArray`, and show a clear unavailable/delete action for malformed entries instead of failing the whole dialog.

### 11. [Low] Minor dialog and focus issues

- Required fields in `confirm()`, `saveName`, `place`, and note edit return silently when empty (`apps/day/day.mjs:768`, `apps/day/day.mjs:960-962`, `apps/day/day.mjs:935-937`). Users get no inline error or invalid-field state.
- Closing details opened from List or Insights tries to focus `[data-node="..."]` (`apps/day/day.mjs:1022`); those views have no map node, so focus falls to the document. Restore focus to the list item or tab control that opened details.
- The `recap.connections` text is displayed without using its `other` target (`apps/day/day.mjs:673`), even when the target theme exists. Making these links clickable would make cross-theme connections useful from details.

## What passed

- `node eval/ui-regressions.mjs`: 13 checks pass. This includes overlap repair, metadata cleanup, save warning source checks, merge limits, history `DOMException` handling, and backup round-trips.
- `node eval/keyboard.mjs`: pass.
- Pure probes confirmed the good behavior of section caps, shared limits in `mergeThemeRecords`, overlap reference remapping, failed-row removal from themes, unowned pages joining the reading list, and `removeItemReferences` cleanup.
- `preview` backup rows remain checked and disabled; failed rows in non-backup imports stay unchecked; duplicate pasted links are excluded by default.
- The no-Chromium limit prevented runtime checks of modal focus, touch pinch, CSS contrast, responsive layout, and actual service-worker storage behavior. The CSS hub finding and all DOM behavior claims are static until a browser test runs.
