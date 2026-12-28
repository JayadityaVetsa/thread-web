# Core Audit Report

Fresh audit of `packages/core` and the evaluation harness. No product code was changed. Evidence comes from commands run in this workspace and `/tmp` probes.

## Tests Run

| Command | Result |
|---|---|
| `node scripts/check.mjs` | Pass (72 files) |
| `node eval/runner.mjs` | Exit 1. **100/121 pass, 21 fail.** Totals: missing 8, looseRelevant 45, contaminated 1, fragmented 19, falseMerge 13. Pass rule is `missing=0 && looseRelevant=0 && contaminated=0 && falseMerge=0` (`eval/runner.mjs:101`). |
| `node eval/runner-heldout.mjs` | Pass: 25/25 |
| `node eval/perf.mjs` | Pass. N=50 36 ms, 100 22 ms, 500 163 ms, 1000 513 ms (analyzeDay). |
| Regression scripts: `grouping`, `sqlite-direct`, `keyboard`, `interstitial`, `dedup`, `pivot`, `research`, `edgecases`, `privacy`, `blocked`, `exactkind`, `multiday`, `adversarial` | All exit 0 |

Probe timings: N=1000 `analyzeDay` took 623 ms, N=2000 took 2161 ms. `insights` with 200/600/1200 search events took 117/1074/4493 ms and returned 0 pivots.

## Verified Defects

### 1. [High] Complete map backups lose research metadata and break when an interstitial row exists
Evidence:
- `mapFile` exports only `{id,url:reopenUrl,title,time,linkParentId,sameTabParentId,description}` per event (`packages/core/map-file.mjs:24-28`).
- `restoreMap` rebuilds groups with only `id`, `title`, `ids`, and optional `goal/sources/facts` (`map-file.mjs:46-58`). It drops `kind`, `reason`, `days`, `recap` (goal, status, findings, open question, shift, connections), `nextQuestion`, and `sections`. It requires `occupied.size === events.length` (`:59`).
- Probe: exported and restored a group with `recap.goal`, `recap.question`, `kind`, `reason`, `sections`, `nextQuestion`. Restored group was `{"id":"g0","title":"Best Laptop","ids":["v0","v1"]}`. All added fields were gone.
- Probe: `https://sqlite.org/isolation.html` with title `Just a moment...` produces `{failed:true, reopenUrl:null, url:'https://sqlite.org/isolation.html'}` in `readDay`. `mapFile` exports `url:null`; re-reading the backup gives 1 event instead of 2. The backup path in `apps/day/day.mjs` checks event count equality, so it refuses full restore and treats the file as filtered visits only. Notes, steps, layout and links are lost. Even without that check, `restoreMap` rejects because failed events are filtered from `allRows` in `inferProjects`, so groups cover fewer events than `events.length` (`projects.mjs:93-96`, `map-file.mjs:59`).
- `restoreMap` also trusts array position for events; it validates count only, not that fresh events match the backup's URLs/times (`map-file.mjs:35,43`).

### 2. [High] Insights pivot calculation is quadratic and blocks the UI on large maps
Evidence: `packages/core/day.mjs:222-230` compares every pair of search events and calls `threadText(...)` on both queries inside the nested loop. `insightView()` in `apps/day/day.mjs:478-488` calls `insights()` synchronously.
Probe: 200 searches → 117 ms, 600 → 1074 ms, 1200 → 4493 ms, all returning 0 pivots. At the allowed 2000 visits this scales to roughly 12 s of main-thread work. Only 4 pivots are displayed (`slice(0,4)`).

### 3. [High] Fragment merges leave stale recaps and drop absorbed project data
Evidence: `cluster.mjs:311-352`. After merging, the code:
- recomputes and overwrites `keep.title` with `clusterName` (`:349-350`), but does not update `keep.recap`, `keep.kind`, `keep.reason`, or `keep.questionSource`;
- concatenates `sections` only when both projects already have sections (`:347`), so the absorbed project's sections are lost if the keeper has none;
- removes the absorbed project (`:351`) without moving `recap`, `nextQuestion`, or remapping `recap.connections[].other` project ids.

Probe: merged a research-memory project (title `Original research title`, `recap.goal='Original goal'`, one section) with a topic project (2 SQLite WAL pages). Result: one project titled `SQLite WAL`, still `kind:'research-memory'`, `recap.goal:'Original goal'`, and connections referencing the removed project id. If the other project had been larger, the recap would vanish entirely.

### 4. [Medium] Wikipedia pages can never join an automatic theme
Evidence: `projects.mjs:107` excludes any event whose URL matches `/wikipedia/i` from `inferResearch`; `cluster.mjs:196` and `topics.mjs` phrase candidates also skip Wikipedia hosts/titles. Rules can still consume Wikipedia text incidentally (probe: `Laptop Wikipedia` ended up inside `Laptop comparison` in `shopping-comparison`), but research and semantic clustering refuse it.
Observed result: in `numerical-solver-divergence-step-size-vs-boundary`, `Numerical stability — Wikipedia` is a relevant page reported as loose. This is a real gap for direct reading of reference articles that clearly support a topic. The heuristic should allow Wikipedia when supported by shared specific terms or strong semantic affinity, not ban it globally.

## Quality / Behavior Failures

Failing dev scenarios and their classification (from `/tmp/audit-core-runner.json`; titles from failing `missingTitles` / `looseTitles` / `contaminatedTitles`):

1. **"Missing" pages are mostly the privacy filter, not grouping:** 8 missing entries include:
   - `Google Flights NYC to Tokyo` (`google.com/flights?q=...`), `transformer papers` (`scholar.google.com/scholar?q=...`), `Scholar: SEI growth battery degradation`: `sanitizeProjectUrl` withholds unknown query parameters and `readDay` drops rows with empty `reopenUrl` (`apps/extension/projects-capture.mjs:92-105`, `day.mjs:22-23`). This is intended privacy behavior and conflicts with eval labels.
   - `Cloudflare 1.1.1.1 DNS resolver help` (IP host), `Factory reset router (abandoned)` (Reddit comments path), `Rayyan systematic review screening` (`/users/sign_in`), `AeroBrew 3000 User Guide` (synthetic `.example` host) — skipped as private/account/not-capturable pages. Also intended.
   - True grouping miss candidate: `Trip planner to museum district` in accessible-museum.
2. **Fragmentation is real and widespread:** 45 loose relevant pages across 21 failing scenarios. Examples: `school-garden` leaves 6 relevant pages loose (`Water-efficient landscaping guide`, `Rain garden runoff management`, seasonal restrictions, `Building a water budget...`) plus 2 fragmented groups and 1 merge; `open-source-license` leaves `GPL-3.0` loose and splits licenses into 3 automatic groups; `hearing-accessible` leaves `Quiet rooms and sensory spaces` and `Student event room booking guide` loose.
3. **`multi-day-research` is an unprovable labeling mismatch:** its 3 rows (`Transformer scaling paper`, `HF model hub`, `PyTorch docs`) share no title words and are 24 h apart; generic heuristics cannot infer one topic from titles/URLs alone. All 3 are loose.
4. **Contamination and split on `shopping-comparison`:** `analyzeDay` output was `g1 Best Laptop [v0,v1,v2]` and `g0 Laptop comparison [v3,v4]`; `v4` (`Laptop Wikipedia`) is in `Laptop comparison` and the expected laptop research is split 3+2. The lone contaminated page in the suite is `Laptop Wikipedia`.
5. **False merges (13 total) are mixed:** some reflect product-useful continuity across eval phase labels (Zotero/EndNote/Mendeley manager+dedup pages merged by tool in `citation-managers`; SEI initial+revised in `battery`; PostgreSQL docs migration+config in `db-migration`). Others look wrong: `open-source License` group merges `Open Source Initiative approved licenses` with `Open Data Commons Open Database License`; `open-source` g0 is named `MIT License` while containing Apache pages too (naming defect from `clusterName`). `archival-newspaper` has 2 false merges and 3 loose relevant pages.
6. **Group naming is inaccurate after merges:** probe on `open-source-license-third-party-dataset` gave `g0 "MIT License" [v1,v2,v4,v9]`, where v2 is Apache 2.0, v4 is Apache full text, and v9 is TLDR MIT summary — half the group is Apache. Reason: `clusterName` picks the most frequent title bigram (`MIT License`, 2/4) even though the group is broader.

## Performance / Risks

- **Research O(N²) inside the 90-minute window:** CPU profile of `eval/perf.mjs` shows `evidence` 46.5% and `inferResearch` 29.4%. `inferResearch` scans every existing group and prior row for every non-search row (`research.mjs:297-321`), calling `evidence()` (`research.mjs:35-44`, three 256-dim similarity calls) each time. Measured 513-623 ms at 1000 visits and 2161 ms at 2000 visits on synthetic pages sharing a topic.
- **`encode.rarity` has no cache:** `embeddings.mjs:38` recomputes `pooled(word)` for each call; clustering calls specificity/rarity repeatedly for title terms and bigrams (`cluster.mjs:43-49, 125-156`). `relate.mjs` caches rarities (`relate.mjs:55-61`), but cluster does not.
- **`insights` is the worst interactive cliff** (finding 2): ~4.5 s at 1200 searches, synchronous on the UI thread.
- **`mergeFragmentProjects`** re-evaluates all eligible project pairs (including cross-page `affinity`) on every merge iteration (`cluster.mjs:322-345`). It is fine at current project counts but is another superlinear loop.
- **Determinism/order:** `analyzeDay` handles 0 or >2000 events with clear errors (`day.mjs:149`); duplicate raw IDs in `readDay` overwrite the id map (probe: duplicate `v0` rows became `v0`,`v1` and grouped as `Other pages`, no crash). `readDay` drops non-HTTPS/malformed URLs before they reach grouping (`day.mjs:15-24`; `https://example.com/a%ZZ/b` is rejected by `researchAddress`).
- **Privacy check:** no core privacy leak found. `readDay` re-sanitizes every URL through `researchAddress`; tracking/parameters/private paths are removed. The privacy-caused eval "misses" above should be documented as intentional, not fixed by weakening filters.

## Missed Opportunities

- No core support for dismissing or answering research-memory open questions. `dismissedQuestionIds` only filters rule-based `nextQuestion` (`projects.mjs:63-84, 157`); `recap.question` always returns.
- The rule layer is a fixed keyword catalogue (laptops, keyboards, SQLite, bootstrap, hosting, static deploy, etc.) with canned prompts (`topics.mjs:16-38`, `projects.mjs:64-83`). It works for those domains but is brittle and opaque for everyday topics; generic clustering carries the rest and currently fragments or over-merges some topics.
- `clusterTopics` still accepts an unused `seeds` parameter and documents seed behavior that is no longer wired (`cluster.mjs:183-207`). Dead code adds confusion.
- Backup schema version 1 has no way to round-trip research fields, so adding new group metadata silently loses it on restore. Export/import needs a versioned schema and a round-trip test.

## Top 3 Recommended Fixes

1. **Make backup/restore lossless and consistent.** Preserve `kind`, `reason`, `days`, `recap`, `nextQuestion`, `sections`, and other group fields in `mapFile`/`restoreMap` with remapped event ids and validated limits. Handle failed/interstitial rows consistently (exclude from backups with an explicit rule, or keep them and ensure grouping/coverage checks account for them). Add a round-trip test with rich research groups and a `Just a moment...` row.
2. **Remove the quadratic interactive/analysis cliffs.** In `insights`, tokenize queries once and compare only candidate pairs (e.g. adjacent searches or bounded/similar pairs), and cache or limit pivots; verify UI stays responsive with 1200+ searches. In `inferResearch`, index candidate priors by time window/keywords/host instead of scanning all rows, and cache `encode.rarity` in clustering. Add perf assertions.
3. **Fix merge semantics and overbroad exclusions/naming.** Transfer or recompute recap metadata when merging, remap/drop connections to absorbed projects, merge sections even when one side is empty, and generate a name that reflects all members. Allow Wikipedia pages to join when affinity is strong instead of banning them globally. Add focused regression tests for these cases without hardcoding scenario labels.
