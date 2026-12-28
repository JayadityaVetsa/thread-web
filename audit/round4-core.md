# Thread Round 4 Core Audit

Scope: HEAD `e120542` on branch `freebuff/53da34a7453332e17f8f4e82`. This is a fresh, read-only audit of `packages/core/*`, `eval/scenarios.mjs`, `eval/heldout.mjs`, `eval/runner.mjs`, `eval/runner-heldout.mjs`, and the pure regression tests. No product or test files were changed. The only repository file written is this report. Node is v24.22.1 and npm is 11.19.1. No Chromium or Chrome binary is installed.

## Commands and observed results

| Command | Observed result |
| --- | --- |
| `node eval/core-regressions.mjs` | Exit 0; `core regressions passed: 16`. |
| `node eval/runner-heldout.mjs` | Exit 0; `heldout total 25 failed 0`. |
| `node eval/runner.mjs` | Exit 1 as expected. `total 121`, `failed 21`, `passed 100`; `strictPass 97`, `groupCountOk 109`. |
| `node eval/perf.mjs` | Exit 0, no threshold. N=50 `analyzeDay` 30.5 ms; N=100 20.5 ms; N=500 144.9 ms; N=1000 500.6 ms; N=2000 varied 2514.9 ms; N=2000 shared vocabulary 4209.2 ms; N=2000 search-heavy 6626.2 ms. |
| Scenario backup probe | 121 development scenarios: `analyzeDay` → `mapFile` → `readDay` → `restoreMap` had 0 failures for 121 scenarios. |

The main gates are green, but the probes below expose untested boundaries.

## Findings

### 1. [High] Saved-map validation and normalization still accept maps that `restoreMap` rejects

**Evidence**

- `restoreMap` enforces text limits at `packages/core/map-file.mjs:58`, `:104`, `:108`, `:112`, `:117`, `:121`, `:125-127`, `:134-135`, `:142-154`, `:164`, and `:181` (for example 1,000 characters for reasons, 1,500 for facts, 300 for section and option titles, 1,200 for recap fields, 200 for link reasons, 40 for kind/status/connection kinds, and 80 for option IDs and question `from`).
- `apps/day/map-model.mjs:140-145` checks only that `goal`, `reason`, `titleOverride`, and `kind` are strings; it does not truncate or reject overlong values. Facts, sections, options, next questions, recap fields, and link reasons are likewise copied mostly unchanged (`:148-187`, `:190-210`, `:212-222`, `:224-259`, `:265-279`).
- `apps/extension/store.mjs:255-262` validates nested list counts and title lengths, but not the text lengths of `reason`, `goal`, `kind`, facts, sections, options, next questions, recap fields, or link reasons (`:285-290` validates only link reference shape, not reason length).
- Probe: a normalized map with `reason` 1,001 characters, `goal` 2,001, `kind` 41, a 1,501-character fact, a 301-character section title, 1,001-character detail, 81-character option ID, 301-character option title, 601-character next-question text, 81-character `from`, 41-character recap status, 1,201-character recap goal/found text, 1,001-character connection text/41-character connection kind, and 201-character link reason passed `validSavedMap` (`LONG_VALID_SAVE true`) and then failed `restoreMap` with `Invalid or incomplete Thread map. Open a complete Thread map backup.`
- A related producer gap exists in `analyzeDay`: `packages/core/day.mjs:223,231` copies `p.title` without a cap, while `inferProjects` accepts `corrections.titles` with no length check (`packages/core/projects.mjs:87,159` and `packages/core/research.mjs:73`). Probe: two SQLite pages plus `corrections.titles.sqlite` of 700 `X` characters produced a 700-character group title; `mapFile` → `readDay` → `restoreMap` then failed with the same restore error. Theme titles are limited to 600 in `MAP_LIMITS.groupTitle` and restore (`map-file.mjs:104`).

**Impact**

A map can be accepted by `normalizeStoredMap` and `day:save`, or produced by `analyzeDay`, and still fail its own portable backup restore. Long legacy or hand-edited map fields can make a saved map un-restorable. The same producer/validator/restorer should share one validated limit table, and `analyzeDay` should cap or reject custom titles before returning.

### 2. [Medium] `analyzeDay` ignores correction-blocked rows and puts them back in the map

**Evidence**

- `inferProjects` treats a page with `notes[id].role === 'Blocked'` as blocked, excludes it from `newest`/`allRows`, and returns it in `blocked` (`packages/core/projects.mjs:89-93`, `:192`).
- `analyzeDay` destructures only `{projects}` from `inferProjects` (`packages/core/day.mjs:223`). It later puts every non-failed event not claimed by a project into `loose` (`:279`, `:291-292`).
- Probe: with two pages and `corrections = {notes: {v1: {role: 'Blocked'}}}`, `inferProjects(...).blocked` was `['v2']` for the three-page probe, and `analyzeDay(...).groups` returned `[{id:'loose', title:'Other pages', ids:['v0','v1']}]` for the two-page probe. The blocked page reappears in the map instead of staying out of grouping.

**Impact**

The correction contract is inconsistent: `inferProjects` treats a correction as a blocked row, but `analyzeDay` cannot honor it. If callers pass saved correction notes, a user-blocked page is still grouped. Either `analyzeDay` should filter `blocked` from `loose` (and keep blocked rows out of maps) or `inferProjects` should not advertise this correction mode. Add a regression for the chosen contract.

### 3. [Medium] The held-out gate can pass when pages are missing or search rows are ignored

**Evidence**

- `eval/runner-heldout.mjs:18` counts a detour as rejected when it is missing or loose (`!ev || loose.has(ev.id)`). That gives credit for missing detours.
- `eval/runner-heldout.mjs:22` increments `looseNonDet` only when a non-detour row is found and loose. A missing non-detour row is not counted in the numerator or denominator except through the flat `nonDetour` count (`:20,23`). Therefore missing useful pages do not reduce `cov`.
- Row lookup is by exact title: `data.events.find(e => e.pageTitle === r.title)` (`:18,22`). `readDay` rewrites Google search page titles to the parsed query (`packages/core/day.mjs:42-50`, `packages/core/projects-capture.mjs:184-192`). Across the 25 frozen held-out scenarios, 12 of 78 non-detour rows are not found by this title lookup; 11 of those 22 rows are Google search rows such as `paris itinerary search` (actual event title `paris itinerary`).
- Probe: cloning `fitness-running` and replacing its `Strava training` URL with `https://gmail.com/` made `readDay` drop that row (`events` 2 vs `rows` 3). The current held-out formula still returned `cov: 1`, `detScore: 1`, `actual: 1`, `pass: true`, even though `Strava training` and the search row were missing.
- `runner-heldout.mjs` also does not reuse the exported `scoreScenario` from `eval/runner.mjs`, so the held-out and development gates apply different scoring rules. All held-out scenarios have `expectedGroupCount: 1`, so held-out does not test multi-theme separation beyond detour handling.

**Impact**

The `heldout total 25 failed 0` result is weaker than it appears. A privacy filter, a title change, or a `readDay` regression that drops or misnames rows can leave coverage high, and missing search rows are never verified. The gate should look up rows by URL/time or row index, fail or count missing non-detour rows, and share one scorer with the development runner.

### 4. [Low] `mapFile` returns live references to the active map state

**Evidence**

- `packages/core/map-file.mjs:43-47` returns `{events: events.map(backupEvent), groups, notes, hidden, expanded, links, positions, name, steps, ...}`. Only `events` is newly mapped; groups, notes, links, positions, and other arrays/objects are original references.
- Probe: after `const file = mapFile(state)`, changing `file.groups[0].title`, pushing into `file.groups[0].ids`, changing `file.notes[0].title`, and changing `file.positions.g0.x` also changed the live `state` values (`stateTitle: Changed`, `stateIds: ['v0','x']`, `stateNote: Changed note`, `stateX: 99`).

**Impact**

Backup creation is not isolated from later state changes. Current download code stringifies immediately, but any caller that builds a backup, mutates or extends it, or serializes it later can corrupt the active map. Deep-clone backup collections or make the backup representation immutable.

### 5. [Low] `linksFromText` keeps trailing punctuation as part of pasted URLs

**Evidence**

- `packages/core/map-file.mjs:10` matches `/https:\/\/[^\s<>"]+/i` and line 11 strips only trailing `.`, `,`, and `;`. It does not strip closing parentheses, brackets, or single quotes.
- Probe: `linksFromText('https://example.org/a)')` returned `['https://example.org/a)']`; `linksFromText('(https://example.org/a)')` returned `['https://example.org/a)']`; a single-quoted link is rejected by the path filter because the quote is not removed. The plain `https://example.org/guide.` and uppercase `HTTPS://example.org/a` cases worked.

**Impact**

Common pasted forms such as Markdown links `[Guide](https://example.org/a)` or parenthesized prose links save a different URL (`...a)`) or skip the link. Strip balanced closing punctuation and single quotes before calling `researchAddress`.

### 6. [Low] `analyzeDay` crashes with a raw `TypeError` on a malformed rich event

**Evidence**

- `analyzeDay` validates only the array length and that at least one event is not failed (`packages/core/day.mjs:217-223`). A rich event with `reopenUrl` set but no `url` reaches `packages/core/research.mjs:15`, which calls `new URL(e.url)`.
- Probe: `analyzeDay([{id:'v0', time:1, rich:true, reopenUrl:'https://example.org/a', pageTitle:'Alpha page'}], encode, false)` threw `TypeError: Invalid URL` instead of a friendly validation error. A second malformed event with `url:'not-a-url', reopenUrl:null, failed:false` was accepted into a loose group instead of being rejected.

**Impact**

The exported core function is brittle for callers that build events directly or import older shapes. Validate each event's `url`, `reopenUrl`, and `time` up front, or normalize rejected rows explicitly, so the caller gets a clear error rather than an exception from deep inside `describe`.

## Architectural observations and missed opportunities

- `packages/core/day.mjs:1` and `packages/core/map-file.mjs:1` import `apps/extension/projects-capture.mjs`. Core depends on the extension layer for privacy sanitization, which inverts the intended package layering and makes core reuse depend on the browser-extension tree. Moving the shared URL sanitizer and privacy rules into a shared core module would simplify both the package boundary and tests.
- The map boundary has no single source of truth for limits: `MAP_LIMITS` covers list counts and theme title length, `map-file.restoreMap` has additional hard-coded text limits, and `normalizeStoredMap`/`validSavedMap` implement their own checks. A shared schema or one exported validator used by all three would prevent findings like #1.
- The held-out and development runners have separate scoring implementations and separate row-matching assumptions. Sharing `scoreScenario` (and using stable row IDs instead of titles) would remove the blind spot in #3.

## What passed

- `analyzeDay` output partitions all usable events and keeps failed rows out of groups for the tested inputs; 121 scenario backup round-trips passed.
- Map-file limits for list counts, first-owner group references, section/fact/option/connection list sizes, and 600-character theme titles pass the existing core regressions.
- `readDay` handles basic privacy reduction, failed rows, `time_usec`/`visitTime` conversion, uppercase schemes, duplicate external IDs, and parent remapping in the tested cases.
- `runner.mjs` reports the documented 121/21/100 development baseline and the extra `strictPass`/`groupCountOk` metrics without changing scenarios.
- `eval/core-regressions.mjs` (16 checks) and `eval/runner-heldout.mjs` (25 scenarios) exit 0.

## Not verified

- Real browser/extension behavior, visual layout, and the worker model load path in a Chrome runtime were not executed; no Chromium is installed.
- GitHub Actions and Node 20 were not run; local checks used Node 24.22.1.
- Long stress runs beyond the supplied `eval/perf.mjs` cases were not timed; the search-heavy 2,000-event case took about 6.6 seconds on this machine.
