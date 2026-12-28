# Thread Round 6 Core Audit

Scope: HEAD `941657d` on branch `freebuff/53da34a7453332e17f8f4e82`. This is a fresh, read-only audit of `packages/core/*`, `eval/scenarios.mjs`, `eval/heldout.mjs`, `eval/runner.mjs`, `eval/runner-heldout.mjs`, `eval/core-regressions.mjs`, and core consumers relevant to analysis behavior. No product or test files were changed. The only repository file written is this report. Node is v24.22.1 and npm is 11.19.1. No Chromium or Chrome binary is installed. I did not run `npm test`, release packaging, package-extension, perf, or anything that writes `dist/`.

## Checks and probes run

| Check / probe | Observed result |
| --- | --- |
| `node eval/core-regressions.mjs` | Exit 0; `core regressions passed: 35`. |
| `node eval/runner.mjs` | Exit 1 as expected. Total 121, failed 21, passed 100; `strictPass` 97, `groupCountOk` 110; no scenario reported contaminated titles. |
| `node eval/runner-heldout.mjs` | Exit 0; `heldout total 25 failed 0 strictFailed 1 missing 1`; strict detail `academic-transformers`. |
| 250-case seeded analyze/save/normalize/restore fuzz probe | 192 cases produced eligible events and passed `validSavedMap`, `normalizeStoredMap`, `mapFile`, `readDay`, and `restoreMap` with 0 failures. |
| Targeted probes | Order-reversed `analyzeDay`, untitled URL-only events, reopenUrl-only merge review, reading-list IDs, manual research-project merging, array assignments, missing-encoder reading lists, and malformed imported metadata (results below). |
| Full scenario order probe | Reversing `data.events` before `analyzeDay` changed grouping for 2 of 121 development scenarios: `shopping-comparison` (2 to 3 groups) and `travel-itinerary` (2 to 3 groups). |

## Findings

### 1. [High] Valid reopenUrl-only saved maps crash merge review and address labeling

`validSavedMap` and `normalizeStoredMap` accept usable events that have only `reopenUrl`. `normalizeStoredMap` preserves such an event without setting `url` (probe below). Several core consumers still assume `event.url` exists and call `new URL(e.url)` directly:

- `packages/core/recap.mjs:158` in `disagreement()` calls `new URL(rows[i].e.url)` and `new URL(rows[j].e.url)`. `mergeReview()` calls this at `packages/core/merge.mjs:70` for every left/right page pair.
- `packages/core/journeys.mjs:266` in `readableAddress()` calls `new URL(e.url)` after checking only `e.reopenUrl`.

**Evidence**

```text
raw map: events v0/v1 have reopenUrl and no url
normalizeStoredMap -> [{id:'v0', url: undefined, reopenUrl:'https://example.org/a'}, ...]
validSavedMap(normalized) -> true
mergeReview(group0, group1, eventMap, encode) -> TypeError: Invalid URL
  at disagreement (packages/core/recap.mjs:158)
  at mergeReview (packages/core/merge.mjs:70)
readableAddress({reopenUrl:'https://docs.python.org/3/', url:undefined, title:'x'}) -> TypeError: Invalid URL
```

**Impact:** A valid normalized saved map can open, but merging two themes through the analysis worker (`apps/day/analysis.mjs` calls `mergeReview` with UI state events) fails with a raw `Invalid URL` message. Core helper `readableAddress` has the same defect. `analyzeDay` repairs this shape in `normalizeAnalyzeEvents` (`packages/core/day.mjs:253-255`), so surrounding core paths disagree about the supported event shape.

**Recommendation:** Use one `eventUrl(e) = e.reopenUrl || e.url` helper in `disagreement`, `readableAddress`, and other direct `new URL(e.url)` consumers, or normalize events before merge review. Add a regression that normalizes a reopenUrl-only map and successfully merges its themes.

### 2. [High] Untitled URL-only events crash core analysis in two paths

`normalizeAnalyzeEvents` accepts a usable event with a valid URL and no title fields (`packages/core/day.mjs:236-255`). `normalizeStoredMap` and `validSavedMap` also accept such an event. However, two core paths pass its missing title to code that assumes a string:

- `contextualize()` (`packages/core/day.mjs:108-110`) calls `threadText(label(e))` and `encode(text)`; when the event follows a search, `label(e)` is `undefined`. `threadText` calls `query.normalize(...)` at `packages/core/relate.mjs:32`.
- `groupReadingList()` (`packages/core/day.mjs:143`) calls `threadText(label(event))` for every loose event when `pasted` is true.

**Evidence**

```text
normalized map event {id:'v0', time:..., url:'https://example.org/a'}
validSavedMap(normalized) -> true

analyzeDay([googleSearchEvent, {id:'u0', time:..., url:'https://example.org/a', reopenUrl:'https://example.org/a'}], encode, false)
-> TypeError: Cannot read properties of undefined (reading 'normalize')
   at threadText (packages/core/relate.mjs:32)
   at describe (packages/core/day.mjs:109)
   at contextualize (packages/core/day.mjs:118)

analyzeDay([untitledUrlOnlyA, untitledUrlOnlyB], encode, true)
-> TypeError: Cannot read properties of undefined (reading 'normalize')
   at threadText (packages/core/relate.mjs:32)
   at groupReadingList (packages/core/day.mjs:143)
```

**Impact:** A valid saved map or direct API call that contains a legacy untitled URL-only event crashes map analysis instead of leaving it loose or labeling it by host. The UI analysis worker turns this into an error message, so the user cannot analyze the map. The same failure occurs in `analyzeDay` without an encoder for the pasted reading-list path.

**Recommendation:** Default labels to an empty string (`label(e) ?? ''`) before `threadText`/`encode`, and make `threadText` defensive for undefined/non-string input. Add regressions for untitled URL-only events with a search and with `pasted=true`.

### 3. [Medium] `analyzeDay` grouping depends on input array order

`analyzeDay` starts with `normalizeAnalyzeEvents(events)` (`packages/core/day.mjs:370-371`) without sorting by time. `contextualize()` (`packages/core/day.mjs:105-134`) processes events in array order and attaches `searchHint` only to pages that appear after a query in that array. Other helpers sort internally, so the mixed contract produces different groupings for the same set of visits.

**Evidence**

Minimal sorted vs reversed probe with three events (Google search `best laptop` at t0, `MacBook Pro` at t+1m, `Dell XPS` at t+2m):

```text
sorted:   [{'title':'Best Laptop','kind':'research-memory','ids':['v0','v1','v2']}]
          contextualize searchHint: v1 -> v0, v2 -> v0
reversed: [{'title':'Laptop comparison','kind':'comparison','ids':['v1','v2']},
           {'title':'best laptop','ids':['v0']}]
          contextualize searchHint: none
```

Reversing `data.events` for all 121 development scenarios changed grouping in `shopping-comparison` and `travel-itinerary`. For `shopping-comparison`, sorted input scores `tp 3`, `looseRelevant 1`, `pass false`; reversed input scores `tp 4`, `looseRelevant 0`, `fragmented 1`, `groupCount 2 / expected 1`, `pass true`, `strictPass false`. Thus the same visits can switch the legacy benchmark result solely through array order.

**Impact:** Results are not deterministic for callers that pass saved-map order (normalization explicitly preserves legacy event order in some paths) or reorder events. The benchmark also masks the difference because its legacy pass rule ignores fragmentation and group count.

**Recommendation:** Sort a copy of usable events by `time` with a stable tie-breaker (for example `id`) at the start of `analyzeDay`, or document and enforce chronological order at the boundary. Make `contextualize` independent of caller order too. Add a regression that analyzes the same events in shuffled order and compares membership.

### 4. [Medium] Pasted reading-list groups can collide with event IDs and produce maps that cannot save or restore

`groupReadingList()` creates groups with `id: 'g' + groups.length` directly (`packages/core/day.mjs:185`), bypassing `newGroupId()` and its `usedGroupIds` set (`packages/core/day.mjs:377-387`). `newGroupId` is used for rule/research groups, query groups, and the loose group, but not for reading-list groups. A legal event ID such as `g1` can therefore equal a generated group ID.

**Evidence**

Four direct events with IDs `g0` through `g3`, titles `web performance server`, `web error container apache settings`, `Unrelated Cooking Recipe`, and `Unrelated Cooking Guide`, analyzed with `pasted=true`:

```text
groups:
  {id:'g0-2', title:'Unrelated Cooking', ids:['g2','g3'], kind:'topic'}
  {id:'g1', title:'web performance server', ids:['g0','g1']}

validSavedMap(state) -> false
normalizeStoredMap(state) -> Error: This saved map repeats an item id. Download a copy or start fresh.
restoreMap(mapFile(state), readDay(...).events) -> Error: Invalid or incomplete Thread map.
```

**Impact:** `analyzeDay` returns a map that immediately fails save validation, normalizer, and backup restore. Normal `readDay` IDs are `v0...`, which hides this in the browser import path, but `analyzeDay` explicitly accepts arbitrary safe IDs and saved maps can use them.

**Recommendation:** Allocate reading-list group IDs through `newGroupId` or add every generated reading-list ID to the shared used-ID set and assert uniqueness in `cleanAnalysis`. Add a regression using event IDs `g0`/`g1` with a pasted reading list.

### 5. [Medium] Fragment merging collapses distinct manually assigned research projects and overwrites custom titles

`mergeFragmentProjects()` marks every `research-memory` project with `!searchCount` as mergeable (`packages/core/cluster.mjs:310-313`). `summarize()` does not expose whether a research project was created by an explicit `research-*` assignment, and `mergeFragmentProjects` then recomputes `keep.title` with `clusterName()` (`packages/core/cluster.mjs:453-454`).

**Evidence**

Four similar FastAPI pages assigned to two separate research projects with explicit titles:

```text
corrections: assignments v0,v1 -> 'research-foo'; v2,v3 -> 'research-bar'
             titles: research-foo -> 'My Foo Project', research-bar -> 'My Bar Project'
analyzeDay -> [{
  id:'g0', title:'FastAPI Deployment', kind:'research-memory',
  ids:['v0','v1','v2','v3']
}]
```

Both manual project boundaries disappear and both custom names are lost. The same happens with `Alpha`/`Beta` titles.

**Impact:** Manual research projects are silently merged into one automatic project, and user-visible project names are replaced by generated topic names. This conflicts with the stated boundary in `linkTrails` / `inferResearch` that hand-made projects keep their membership, and it can remove separate research threads from the map.

**Recommendation:** Preserve a `fixed`/manual marker from `summarize()` and exclude fixed projects from `mergeFragmentProjects`, or at minimum never merge two fixed projects and never overwrite an explicit `titles[keep.id]`. Add a regression for two assigned research projects with distinct custom titles.

### 6. [Medium-Low] Multiple-assignment arrays are handled inconsistently and depend on array order

`sanitizeCorrections` accepts an array of assignment strings for one visit (`packages/core/projects.mjs:34-38`). Rule matching and journeys flatten arrays (`projects.mjs:180`, `journeys.mjs:167-172`), but `inferResearch` uses regex coercion and strict equality on the raw value:

- `packages/core/research.mjs:260` tests `/^research-/.test(assignments[e.id])`, which coerces an array to a comma-joined string.
- `packages/core/research.mjs:279` and `:287` compare `group.id === fixed`, where `fixed` can be an array, so no existing group matches.
- `packages/core/research.mjs:266` checks `assignments[r.e.id]==='research-'+r.e.id` and `named.has(assignments[r.e.id])`, also failing for arrays.

**Evidence**

Same events (Google search `best laptop`, MacBook Pro, Dell XPS) with the same two assignment values in opposite array order and `titles: {'custom-x':'Custom'}`:

```text
['research-v0','custom-x'] -> [
  {title:'Best Laptop', kind:'research-memory', ids:['v0','v1','v2']}
]
['custom-x','research-v0'] -> [
  {title:'Laptop comparison', kind:'comparison', ids:['v1','v2']},
  {title:'Custom', kind:'collection', ids:['v0']}
]
```

**Impact:** A valid correction payload changes grouping, kind, and project titles solely from array order. The `research-*` assignment is effectively ignored or leaks into a generated fixed group depending on order.

**Recommendation:** Normalize every assignment value to a consistent collection (or reject arrays if only one owner is supported), and use flattened membership checks in `inferResearch`, `personal`, and `named` logic. Add an order-independent regression for multi-assignment corrections.

### 7. [Low-Medium] Missing encoder crashes pasted reading-list grouping

`groupReadingList()` calls `encode(text)` unconditionally at `packages/core/day.mjs:145`, although other core helpers treat `encode` as optional (`contextualize` returns early at `day.mjs:106`; `inferResearch` and `clusterTopics` use optional checks). `analyzeDay` calls `groupReadingList` whenever `pasted && loose.size` and no event has a query (`day.mjs:446`).

**Evidence**

```text
analyzeDay([{id:'a', time:..., url:'https://a.example.org/a', reopenUrl:'https://a.example.org/a', pageTitle:'Alpha Beta'}], undefined, true)
-> TypeError: encode is not a function
   at groupReadingList (packages/core/day.mjs:145)
   at analyzeDay (packages/core/day.mjs:446)
```

The same happens when `encode` is `null`; with a single loose event there is no cluster group to remove it from the loose set first. The normal browser worker currently always loads an encoder, but the exported core contract and regression callers use an optional encoder.

**Recommendation:** Skip encoder-dependent similarity in `groupReadingList` when `encode` is not callable (or use a defined word-overlap fallback), and add a no-encoder reading-list regression.

### 8. [Low] Malformed imported descriptions and headings are stringified instead of rejected

`readDay` correctly ignores non-string titles, but still passes `row.description` and every `row.headings` element through `cleanText`, which calls `String(value ?? '')` (`apps/extension/projects-capture.mjs:217`). `readDay` uses those values at `packages/core/day.mjs:48` and `:53`.

**Evidence**

```text
readDay([{url:'https://example.org/a', pageTitle:'Alpha', description:{secret:1}, headings:[5,{x:1}], time:...}])
description -> "[object Object]"
headings -> ["5", "[object Object]"]

description: 42 -> "42"
description: ['a'] -> "a"
```

**Impact:** Malformed JSON imports gain misleading text that participates in grouping, recap points, and search. This is low in normal Chrome exports but inconsistent with the explicit type checks around titles and event text fields.

**Recommendation:** Validate that `description` is a string and that every heading is a string before cleanup; drop invalid fields or throw a friendly import error. Add a regression for non-string description/headings.

## Test and scoring weaknesses

- `eval/runner.mjs` legacy `pass` ignores `fragmented` and `groupCountOk` (`eval/runner.mjs:99-102`). Three development scenarios pass legacy but fail strict: `sqlite-debugging` (`groupCount 2`, expected 3, `fragmented 1`), `quiet-keyboard` (`groupCount 3`, `fragmented 1`), and `community-college-transfer` (`groupCount 3`, expected 1, `fragmented 1`). These are real split/wrong-count gaps that the legacy pass rule does not enforce.
- `scoreScenario` treats any non-loose group as grouped, including a lone query-only group. In the reversed `shopping-comparison` probe, the isolated `best laptop 2026` query group makes `tp 4`, `looseRelevant 0`, and `pass true` even though the search is separated from the product pages (`fragmented 1`, `groupCount 2 / expected 1`). The query row's expected group is not required to match the pages' group. This lets a split row pass the legacy rule.
- `eval/runner-heldout.mjs` `heldoutEvent()` (`:9-17`) has no `used` set. With two rows sharing title `Same` and one event, both rows resolve to the same event: probe output `['v0','v0']`. Current held-out fixtures have no duplicate-title pair, but a future fixture could double-count one event.
- `eval/core-regressions.mjs` has 35 checks and good coverage of shared limits, malformed corrections, detours, URL-only related pages, titles, and scorer reuse, but no checks for the eight findings above: input-order determinism, untitled URL-only contextualization, reopenUrl-only merge review, reading-list ID unique allocation, manual research project merge/title preservation, assignment array order, pasted no-encoder grouping, or malformed description/headings.
- The development benchmark baseline remains 121 total / 21 failed / 100 passed; no scenario or threshold was changed. The order probe shows the baseline is also order-sensitive, so future fixes should preserve sorted-input results and add explicit determinism checks rather than relying on the legacy pass rule.

## Verified clean areas

- Core regressions pass all 35 checks, including shared limit enforcement, friendly malformed-correction errors, map ID reservation, URL-only related pages, Wikipedia detour exclusion, pre-search page attachment, custom collections, and backup round-trip.
- The 250-case seeded fuzz probe produced 192 accepted maps with 0 `validSavedMap` / `normalizeStoredMap` / `mapFile` / `readDay` / `restoreMap` failures. The remaining cases had no eligible events under `readDay`.
- Development benchmark output is unchanged at 121 total / 21 failed / 100 passed, with `strictPass` 97, `groupCountOk` 110, and no contaminated detour titles in the current result.
- Held-out output remains 25 total / 0 failed, with `strictFailed 1` and `missing 1` (`academic-transformers`).
- `linksFromText`, map backup snapshots, closed-vocabulary rule matching, canonical URL checks, shared limits, and privacy filtering are covered by existing regressions and did not fail these probes.

## Not verified

- No real Chrome or Chromium runtime, browser rendering, service worker, or DOM interaction was available; extension and UI behavior was outside this audit except where core APIs are called by them.
- GitHub Actions and Node 20 were not run locally; local Node is v24.22.1 with npm 11.19.1.
- I did not run `npm test`, release packaging, package-extension, `eval/perf.mjs`, or anything that writes `dist/`, by audit assignment. The full delivery gate and performance checks were not independently rerun here.
- No long-duration stress test, memory test, or adversarial max-size timing measurement was performed.
