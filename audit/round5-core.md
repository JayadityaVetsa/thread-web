# Thread Round 5 Core Audit

Scope: HEAD `7aba1b9` on branch `freebuff/53da34a7453332e17f8f4e82`. This is a fresh, read-only audit of `packages/core/*`, `eval/scenarios.mjs`, `eval/heldout.mjs`, `eval/runner.mjs`, `eval/runner-heldout.mjs`, `eval/core-regressions.mjs`, and `eval/perf.mjs`. No product or test files were changed. The only repository file written is this report. Node is v24.22.1 and npm is 11.19.1. No Chromium or Chrome binary is installed.

## Checks and probes run

| Check | Observed result |
| --- | --- |
| `node eval/core-regressions.mjs` | Exit 0; `core regressions passed: 24`. Includes a 100-case seeded analyze/partition/backup fuzz loop. |
| `node eval/runner.mjs` | Exit 1 as expected. `total 121`, `failed 21`, `passed 100`; `strictPass 97`, `groupCountOk 109`. |
| `node eval/runner-heldout.mjs` | Exit 0; `heldout total 25 failed 0 strictFailed 1 missing 1`; strict detail `academic-transformers`. |
| `node scripts/check.mjs` | Exit 0; 53 modules, 120 local imports, 11 HTML assets, 4 JSON files, 7 manifest assets, model assets OK. |
| `node eval/perf.mjs` | Exit 0, no threshold. N=50 `analyzeDay` 34.2 ms; N=100 24.4 ms; N=500 165.9 ms; N=1000 684.1 ms; N=2000 varied 2818.8 ms; N=2000 shared vocabulary 5687.7 ms; N=2000 search-heavy 8604.1 ms. Timings vary with machine load. |
| Round-trip probe | 121 development + 25 held-out scenarios: `readDay` -> `analyzeDay` -> `mapFile` -> `readDay` -> `restoreMap` had 0 failures; `roundtrip checked 146 failed 0`. |
| Rule/Wikipedia probe | `readDay` Laptop Wikipedia + MacBook + Dell -> one group titled `Laptop comparison` containing `Laptop — Wikipedia`, `MacBook Pro`, and `Dell XPS`. |
| Pre-search page probe | MacBook (t0), Google `best laptop` (t+1m), Dell (t+2m) -> group `Best Laptop` contains search + Dell; `MacBook Pro` is loose. |
| Manual custom-assignment probe | `analyzeDay` with rich events and `{assignments:{v0:'custom-books'}, titles:{'custom-books':'My books'}}` -> group `My books` has `kind:'research-memory'` and automatic-branch reason, not `kind:'collection'`. |
| Malformed corrections probe | `notes:null`, `titles:null`, `points:null`, `branches:null`, `ignoreIds:null`, and `visitOnly:{}` all throw raw `TypeError`; details below. |
| URL-only related-pages probe | Same event titles with `reopenUrl` -> `['a']`; with only `url` -> `[]`. |
| Loose-ID collision probe | Single event `id:'loose'` -> group `{id:'loose-2', title:'Other pages', ids:['loose']}`. |
| Bad-title import probe | Row `pageTitle:{secret:1}` -> event `pageTitle:'[object Object]'`. |
| Multi-URL line probe | `linksFromText('https://example.org/a https://example.org/b', clock)` -> 1 event, `skipped:0`; second URL is silently ignored. |

## Findings

### 1. [Medium] Rule-based projects absorb Wikipedia detour pages, contaminating themes

`inferProjects` removes Wikipedia URLs only from `researchInput` at `packages/core/projects.mjs:107`. It passes every other row into rule matching at `:116`; `direct(row, rule)` at `:35` only checks `rule.exclude`, `rule.anchor`, and `rule.context`. Only the SQLite rule has a Wikipedia exclude (`packages/core/topics.mjs:32`); the laptop, keyboard, hosting, static-publishing, paper-reproduction, debugging, and resampling rules have none. By contrast, `clusterTopics` and `phraseCandidates` explicitly skip broad Wikipedia detours (`packages/core/cluster.mjs:205`, `packages/core/topics.mjs:77`).

**Evidence**

- Direct probe with `https://en.wikipedia.org/wiki/Laptop` ("Laptop — Wikipedia"), `https://www.apple.com/macbook` ("MacBook Pro"), and `https://www.dell.com/xps` ("Dell XPS") produced one `Laptop comparison` group with all three pages, including the Wikipedia page as an `Other leads` source. With no search, the Wikipedia page itself supplies the second distinct address needed for the rule to create a group.
- `node eval/runner.mjs` reports `shopping-comparison` as `contaminated 1 [ 'Laptop Wikipedia' ]`, `groups 2 expected 1`, and `frag 1`. The dev scenario explicitly marks `Laptop Wikipedia` as a detour. It is grouped into `Laptop comparison` alongside `ThinkPad X1` while the search, MacBook, and Dell form a second research group.

**Impact:** A common summary/encyclopedia page can create or contaminate a rule theme and split the rest of the activity into another group. The detour policy is applied in three inference paths but not in rule matching. Add a shared Wikipedia/detour guard in rule matching or a general `exclude` default for all rules, with a regression for a rule anchor matching a Wikipedia title.

### 2. [Medium] Pages visited before a search never join that search's research group

`inferResearch` processes non-search rows in ascending time order (`packages/core/research.mjs:284-325`). It only compares a page with prior group rows and skips negative gaps at `:301-302`:

```js
const gap=e.time-prior.e.time;
if(gap<0||gap>90*minutes)continue;
```

Therefore a page visited before the query that names it cannot attach to the later query's group. This is not limited to old pages: the common workflow "open option A, open option B, search A vs B" loses both option pages from the comparison thread unless a separate rule or journey happens to claim them.

**Evidence**

- MacBook Pro at `t0`, Google search `best laptop` at `t0+1m`, Dell XPS at `t0+2m`: `analyzeDay` returns group `Best Laptop` with `['best laptop', 'Dell XPS']` and loose group with `['MacBook Pro']`. Moving MacBook after the search attaches it normally.
- A similar FastAPI/Flask probe (`FastAPI` and `Flask` pages first, then Google search `fastapi vs flask`, then FastAPI tutorial) leaves both option pages in `loose`; the research group contains only the search and tutorial. The title/casing also falls back to `Fastapi vs Flask` because the FastAPI page is outside the group.

**Impact:** Direct visits that motivated a later search are absent from the theme, recap, and option list. This weakens exactly the "research trail" behavior that maps are meant to show. Consider allowing a later query to claim compatible earlier pages within a bounded window, with the same semantic/headline evidence thresholds used for later pages, and add a regression for pages-before-search.

### 3. [Medium] Rich visits manually assigned to a `custom-*` project become `research-memory` instead of a collection

`inferResearch` treats both `research-*` and `custom-*` assignments as research rows at `packages/core/research.mjs:260`, provided the visit is rich (`richHomes`) or the ID starts with `research-`. For normal rich capture, a `custom-*` assignment is therefore consumed into a research group before `projects.mjs` reaches its personal-collection branch at `packages/core/projects.mjs:167-178`. The comment there says manual collections should use `kind:'collection'` and reason `You grouped these visits.`, but `semanticIds` (`projects.mjs:108-114`) removes those visits from `rows` first.

**Evidence**

- `analyzeDay` with two rich pages and `{assignments:{v0:'custom-books'}, titles:{'custom-books':'My books'}}` returns a group `{title:'My books', kind:'research-memory', reason:'Branches are inferred from on-device text similarity...', ids:['v0']}` plus a loose page. The collection candidate with ID `custom-books` is never added.
- Assigning both pages to `custom-books` similarly returns one `research-memory` group; the collection branch at `projects.mjs:175` never runs. Basic/legacy non-rich events behave differently because they do not enter `inferResearch`, creating a second inconsistency for the same correction.

**Impact:** User-created collections change kind, lose the "You grouped these visits." explanation, and show automatic recap/branch text unrelated to the manual grouping. Exclude `custom-*` from `inferResearch` row selection or mark those groups as fixed collections before `semanticIds` is computed. Add tests for rich and non-rich custom assignments.

### 4. [Medium-Low] `analyzeDay` and `inferProjects` have no validation boundary for `corrections`

`analyzeDay` validates event shape carefully (`packages/core/day.mjs:226-...)`, but passes `corrections` unchanged to `inferProjects` (`day.mjs:387`). `inferProjects` destructures nested fields with defaults only for `undefined` (`packages/core/projects.mjs:87-96`) and calls methods on them directly: `notes[e.id]` at `:89`, `ignoreIds.includes` at `:89`, `new Set(corrections?.visitOnly??[])` at `:96`, `Object.hasOwn(overrides, ...)` at `:102`. `research.mjs` also calls `Object.keys(titles)` (`research.mjs:267`) and indexes `branches[row.e.id]` (`:332`).

**Evidence**

Running `analyzeDay` with two valid events and each correction value produced raw `TypeError` exceptions, not friendly validation errors:

- `{notes:null}` -> `Cannot read properties of null (reading 'v0')`
- `{titles:null}` -> `Cannot convert undefined or null to object`
- `{points:null}` -> `Cannot convert undefined or null to object`
- `{branches:null}` -> `Cannot read properties of null (reading 'v0')`
- `{ignoreIds:null}` -> `ignoreIds is not iterable`
- `{visitOnly:{}}` -> `object is not iterable`

Other public helpers are similarly brittle for partial normalized input: `insights([{id:'x',time:...}], ...)` throws `TypeError: Cannot read properties of undefined (reading 'normalize')` at `day.mjs:480` because `label(e)` is undefined and `threadText` tokenizes it. `relatedPages(events, undefined, encode)` also calls `phrase.trim()` without checking the type.

**Impact:** The extension/UI currently passes no corrections through the day worker (`apps/day/analysis.mjs:11`), so normal browser use is not affected today. Any caller that passes saved or imported correction metadata can get an unhandled `TypeError`, which is inconsistent with the explicit validation and friendly-error work in `analyzeDay` and backup restore. Normalize or validate the correction maps (`assignments`, `notes`, `titles`, `ignoreIds`, `dismissedQuestionIds`, `points`, `branches`, `visitOnly`) up front and add malformed-shape tests.

### 5. [Low] Core consumers disagree on the accepted event URL shape

The current saved-map contract accepts a usable event with only `url` (and a failed row with `url` plus null/absent `reopenUrl`). `analyzeDay` normalizes such events into both fields (`packages/core/day.mjs:247-252`), but `relatedPages` still rejects every event without `reopenUrl` at `packages/core/day.mjs:467`:

```js
if(!e||e.failed||!e.reopenUrl)continue;
```

and deduplicates by `e.reopenUrl` at `:469`.

**Evidence**

- `relatedPages` with two titles and both `url` and `reopenUrl` returns `['a']` for query `FastAPI`.
- The same two events with only `url` return `[]`.
- A URL-only usable event is accepted by `normalizeStoredMap` and shown as readable in the current UI contract (round-4 change), so opening/reloading a map that contains such a legacy row makes related-page search silently ignore it.

**Impact:** Legacy or repaired saved maps can contain URL-only pages that cannot appear in related-page results. Use `const url=e.reopenUrl||e.url` for the guard and key. Add a regression for URL-only events.

### 6. [Low] Reserved `loose` bucket ID is silently renamed when an event uses the ID `loose`

`SAFE_MAP_ID` accepts `loose`, and `analyzeDay` accepts any safe event ID. `newGroupId('loose')` at `packages/core/day.mjs:376-384` renames the synthetic loose bucket to `loose-2` when an event ID collides with it (`:456`). Consumers treat the bucket by exact ID: `eval/runner.mjs:18,33,50,66,77`, `eval/runner-heldout.mjs:27,46`, and UI checks such as `apps/day/day.mjs:357` use `id==='loose'`.

**Evidence**

- `analyzeDay([{id:'loose', time:..., url:'https://example.org/a', reopenUrl:'https://example.org/a', pageTitle:'Alpha'}])` returns `groups:[{id:'loose-2', title:'Other pages', ids:['loose']}]`.
- With an event ID `g0` or other safe strings, group IDs are also adjusted; the special `loose` case is the one that changes semantics because `Other pages` is no longer recognized as the synthetic bucket.

**Impact:** Direct API callers that use an ID equal to `loose` get an ungrouped bucket counted as a real theme by the runners/UI. `readDay` generates `v0...` IDs today, so the browser import path is usually safe, but the core API advertises arbitrary safe IDs. Reserve `loose` for the synthetic bucket (reject or remap the event ID) or make consumers use a non-ID marker/title contract.

### 7. [Low] `readDay` stringifies malformed titles instead of skipping or safely falling back

`readDay` reads `row.pageTitle||row.title` without checking its type (`packages/core/day.mjs:22`), passes it to `isInterstitial`/`cleanText`, and uses the result as `pageTitle` (`:32,45-47`). `cleanText` calls `String(value??'')` (`apps/extension/projects-capture.mjs:208-209`), so malformed imported JSON is accepted with garbage text.

**Evidence**

- `readDay([{url:'https://example.org/a', pageTitle:{secret:1}, time:...}])` returns 1 event with `pageTitle:'[object Object]'`. A numeric `pageTitle:5` becomes `'5'`. Both are then used in grouping, search, and descriptions.

**Impact:** Low in normal Chrome exports, but the import boundary should reject non-string titles or fall back to the sanitized URL title/slug rather than inventing text. The same String coercion applies to `row.title` fallback. Add a type check in `readDay`/`cleanText` callers.

### 8. [Low] `linksFromText` silently drops a second URL on the same line

`linksFromText` processes each non-empty line once and only takes the first match of `/https:\/\/[^\s<>"]+/i` (`packages/core/map-file.mjs:38-49`). It increments `skipped` only when a line has no URL, so a line containing two links returns one event and `skipped:0` for the dropped link.

**Evidence**

`linksFromText('https://example.org/a https://example.org/b', clock)` returns one event (`https://example.org/a`) and `skipped:0`. This is common when users paste a sentence or space-separated bookmark list.

**Impact:** Low, but it is a usability/data-loss gap in a feature described as pasting links. Iterate all matches per line or increment `skipped` for extra links, and add a regression.

### 9. [Low] Evaluation runners still rely on fragile row URLs/titles and miss edge fixtures

`eval/runner.mjs:25` and later scoring passes look up every scenario row by exact `pageTitle`; `eval/runner-heldout.mjs:13-18` tries exact `url`/`reopenUrl`, then falls back to exact `pageTitle`. `readDay` canonicalizes URLs (`https://www.jrailpass.com` -> `https://www.jrailpass.com/`) and rewrites search titles.

**Evidence**

- Across the 121 development scenarios there are no duplicate titles in the current fixtures, but a scan finds `travel-itinerary`/`JR Pass` where `readDay` emits `https://www.jrailpass.com/` for the scenario URL `https://www.jrailpass.com`. Held-out URL matching therefore misses that row and only succeeds through the title fallback.
- A synthetic scenario with two rows sharing a title maps both rows to the first event in `scoreScenario`; a rewritten title with no title fallback becomes `missing` even when the URL/time event exists. `runner.mjs` also has no test for this and uses title equality for `placement`, `fragmented`, and `falseMerge`.
- The new hidden/core edge cases found above (rule Wikipedia detour, pages before search, custom assignment, URL-only related pages, loose-ID collision) are not covered by `eval/core-regressions.mjs`.

**Impact:** Scoring is vulnerable to fixture URL/title rewrites, and the green core tests do not guard several real inference paths. Use URL/time matching (with normalized URL comparison or a stable row index) in both runners and add core regressions for the new cases. This is a test/architecture weakness, not a product regression in the current baseline; the docs currently state held-out uses URL/time matching, which is only partially true for canonicalized URLs.

## Verified clean areas

- `analyzeDay` partitions all usable events and keeps failed rows out of groups for the 24 core regressions and the 100-case seeded fuzz loop.
- All 121 development + 25 held-out scenarios round-trip through `readDay` -> `analyzeDay` -> `mapFile` -> `readDay` -> `restoreMap` with 0 failures.
- Shared limits, backup restore validation, legacy `recap.options`, section/fact/option caps, failed-row cleanup, and `mapFile` snapshot isolation remain intact in the regression suite.
- `mapFile` and `restoreMap` handle malformed backups with friendly errors for the tested cases; `linksFromText` punctuation and semicolon handling work for the earlier cases.
- `runner.mjs` keeps the documented 121/21/100 development baseline and reports the extra quality metrics. `runner-heldout.mjs` keeps the legacy 25/0 gate and reports `strictFailed 1` and `missing 1`.
- `perf.mjs` completes without a threshold; the 2,000-event search-heavy case is the slowest observed at about 8.6 s on this machine (machine load varies).

## Not verified

- Real Chrome extension/service-worker behavior, browser UI rendering, storage quota/session behavior, and touch/gesture behavior were not executed; no Chromium is installed.
- GitHub Actions and Node 20 were not run locally; local runtime is Node v24.22.1 with npm 11.19.1.
- Performance was measured with the existing synthetic `eval/perf.mjs` only; no long-duration or low-memory stress run was performed.
