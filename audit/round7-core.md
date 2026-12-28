# Thread Round 7 Core Audit

Scope: HEAD `320d381` on branch `freebuff/53da34a7453332e17f8f4e82`. This is a fresh, read-only audit of the core analysis package and its evaluation consumers: `packages/core/*` (including the shared capture policy in `capture.mjs`), `eval/scenarios.mjs`, `eval/heldout.mjs`, `eval/runner.mjs`, `eval/runner-heldout.mjs`, `eval/adversarial.mjs`, and `eval/core-regressions.mjs`. I inspected the current files directly rather than relying on earlier audit reports. Only `audit/round7-core.md` was written. Node is v24.22.1 and npm is 11.19.1. No Chromium or Chrome binary is installed.

## Checks and probes run

| Check / probe | Observed result |
| --- | --- |
| `node eval/core-regressions.mjs` | Exit 0; `core regressions passed: 43`. |
| `node eval/runner.mjs` | Exit 1 as expected. Total 121, failed 21, passed 100; `strictPass` 97, `groupCountOk` 110; 0 scenarios reported multi-ownership or dangling-group invariants. |
| `node eval/runner-heldout.mjs` | Exit 0; `heldout total 25 failed 0 strictFailed 1 missing 1`; strict detail `academic-transformers`. |
| `node scripts/check.mjs` | Exit 0; 55 modules, 134 local imports, 11 HTML assets, 4 JSON files, 7 manifest assets, model assets OK. |
| Development results inspection | Legacy pass / strict fail scenarios are `sqlite-debugging`, `quiet-keyboard`, and `community-college-transfer`. The 21 legacy failures include `multi-day-research` (0 groups, 3 loose), `shopping-comparison` (1 loose `ThinkPad X1`), and 19 other documented grouping/privacy gaps. |
| Rule/research precedence probe | `analyzeDay` on the `sqlite-debugging` rows produced a two-row SQLite rule group and a separate `research-memory` group for `sqlite3.connect` + `Isolation In SQLite`; `quiet-keyboard` produced a keyboard rule group, a separate Nuphy `research-memory` group, and a lone query group. |
| Public docs and fragment probes | `sanitizeProjectUrl` and `researchAddress` returned null for Stripe/docs payments, billing, dashboard, and checkout pages. Wikipedia, GitHub README, and example.com blog URLs with `#fragment` returned no event in `readDay` in both rich and basic modes (base URL was not kept). |
| Saved-map contract probes | `validSavedMap` and `normalizeStoredMap` kept failed-event IDs in group `sources`, `facts`, and `sections`. `validSavedMap` accepted two `expanded` group IDs and `restoreMap` returned both, while `normalizeStoredMap` reduced them to one. `mapFile` and `restoreMap` omitted top-level `sources` and `demo` even though `validSavedMap` accepted them. |
| `insights()` order probe | With one research group containing a search and two pages, sorted events gave `open: []`, while reversed events gave `open: ['best laptop for robotics']` and a `Revisit “best laptop for robotics” — still open.` next action. |
| Scorer failed-row probe | `groupingInvariantProblems` on one usable event and one failed event returned `['event v1 is not owned by any group']`; `scoreScenario` returned `pass: false`, `strictPass: false`, and `invariantOk: false` for a valid map with a failed backup row. |
| `readDay` timestamp probe | `readDay([{url:'https://sqlite.org/wal.html', time:true, ...}])` accepted the row with `time: 1`; `time:'1700000000000'` was accepted as a numeric string. |
| Topic clustering probe | `community-college-transfer` produced three separate topic groups (`Scholarship` with v3/v5, `Transfer` with v0/v4, `SMC` with v1/v2) for rows all labeled expected group `transfer`, instead of one theme. |

## Findings

### 1. [Medium] Rule themes lose matching pages to automatic research-memory groups and stray query groups

**Evidence**

- `inferProjects` runs `inferResearch` before applying topic rules (`packages/core/projects.mjs:169-178`). `semanticIds` from every research project removes those visits from `rows` before `direct()`/rule matching at `:176-178`.
- `inferResearch` treats every rich page without a manual assignment as an automatic research row (`packages/core/research.mjs:262-264`), even when the page is a clear rule anchor.
- `sqlite-debugging` rows all match the SQLite rule (`sqlite.org/wal.html`, `sqlite3.connect — Python docs`, `Isolation In SQLite`, `busy handler discussion`). Actual output was:
  - `g0`: `SQLite transactions and locking` with `v0`, `v3`;
  - `g1`: `Sqlite3.connect` (`research-memory`) with `v1`, `v2`;
  - `loose`: `SQLite — Wikipedia`.
  The split makes `fragmented: 1` and `strictPass: false`; `sqlite-debugging` passes only the legacy rule.
- `quiet-keyboard` produced `Keyboard comparison` (`v3`, `v4`), `Nuphy Air75 V3` (`research-memory`, `v1`, `v2`), and a lone `qv0` query group (`v0`); its query is not attached to the keyboard rule group. It also reports `fragmented: 1` and `strictPass: false`.

**Impact:** A person who visits clear rule-matching pages sees duplicate themes, split recap/options, and weaker research trails. The legacy pass rule hides the split because every expected row is still in *some* non-loose group.

**Recommendation:** Give explicit rules priority over automatic research-only grouping, or exclude rows that strongly match a rule from automatic `inferResearch` rows. Attach searches that match a rule group to that group. Add strict regressions for `sqlite-debugging` and `quiet-keyboard` grouping.

### 2. [Medium] Public documentation pages about payments, billing, dashboards, and checkout are still blocked

**Evidence**

- `privatePath` includes `checkout`, `payments?`, `billing`, `dashboard`, `patients?`, `password`, and related terms (`packages/core/capture.mjs:8`). The documentation allowlist `docPublicTerm` only covers chat, messages, settings, users, auth, oauth, accounts, and profiles (`:38`), and `privateAddressPath` requires one of those terms in docs context (`:79-96`).
- Probes in both basic and rich capture returned no safe reopen URL:
  - `https://docs.stripe.com/payments/accept-a-payment` -> `null`;
  - `https://stripe.com/docs/payments/accept-a-payment` -> `null`;
  - `https://docs.example.org/reference/dashboard/guide` -> `null`;
  - `https://docs.example.org/guides/billing/overview` -> `null`;
  - `https://docs.example.org/reference/checkout/guide` -> `null`;
  - `https://docs.example.org/reference/patients/guide` -> `null` (`health`).
- Existing public docs paths such as `.../reference/settings/guide` and `.../reference/webhooks/guide` pass.

**Impact:** Public API and product documentation about payment integration, billing, dashboards, and checkout is lost. This is the same class of overblocking fixed for auth/OAuth pages in round 6, now in other common documentation topics.

**Recommendation:** Add public documentation topics such as payments, billing, checkout, dashboard, and account-management documentation to docs-context allowances while keeping concrete credential actions (`login`, `signin`, `password`, `token`, `secret`, `reset`, `callback`) blocked. Add allow/block probes for docs hosts and path-based docs contexts.

### 3. [Medium] Safe public URL fragments cause the whole visit to be skipped instead of keeping the clean base page

**Evidence**

- `sanitizeProjectUrl` returns an opaque redacted stub with `reopenUrl: null` whenever a non-tracking hash or unknown query is present (`packages/core/capture.mjs:186-195`). `readDay` requires `info.reopenUrl` for non-challenge rows (`packages/core/day.mjs:30`), so these rows are discarded.
- Probes in rich and basic modes both produced `No eligible pages`:
  - `https://en.wikipedia.org/wiki/SQLite#History`;
  - `https://github.com/org/repo#readme`;
  - `https://example.org/blog/post#comments`.
- README says “Tracking parameters and fragments are removed” for basic capture (`README.md:65`), while line 69 says rich-off imports skip pages that need unknown fragments. In both modes generic fragments are dropped; only docs-host sections such as `https://sqlite.org/wal.html#section` or readthedocs sections are kept through `reviewableAddress`.

**Impact:** Common research visits that merely include an anchor (Wikipedia sections, GitHub README headings, article comments, documentation anchors on non-whitelisted hosts) disappear completely. Users lose public pages whose base URLs are safe and useful.

**Recommendation:** For simple safe fragments, keep the clean base URL (or a reduced clean page) under the existing privacy rules; preserve strict review for sensitive hash words and keep docs section identities. Add regressions for common public anchor URLs and sensitive fragments. At minimum, make the README and capture copy consistent by stating that all non-doc fragments cause the visit to be skipped.

### 4. [Medium-Low] Saved-map validation, normalization, and UI rendering disagree on failed references and expanded branches

**Evidence**

- `validSavedMap` accepts group `sources`, `facts`, `sections`, options, next-question, and link references from `eventIds`, which includes failed event IDs (`apps/extension/store.mjs:349-382`). `normalizeStoredMap` and `restoreMap` also keep failed IDs in those fields (`apps/day/map-model.mjs:243-340`, `packages/core/map-file.mjs:173`).
- Probe: a map with usable `v0` in `g0` and failed `v1` referenced by `g0.sources`, `g0.sections`, and `g0.facts` returned `validSavedMap: true`, normalized to keep `v1` in all three fields, and restored with those references intact. `analyzeDay` excludes failed IDs from every group field via `usableIds` (`packages/core/day.mjs:370`, `:255-362`).
- Probe: `validSavedMap` accepted `expanded: ['g0', 'g1']`; `restoreMap` returned `['g0', 'g1']`; `normalizeStoredMap` returned `['g0']` (`apps/extension/store.mjs:445-446`, `apps/day/map-model.mjs:421-427`). The workspace renders only `state.expanded[0]`.

**Impact:** A saved map can pass validation and then change on reload. Failed pages appear in section/page counts and metadata even though the analysis contract treats them as excluded from theme evidence. A backup can restore two expanded branches that the reload path drops.

**Recommendation:** Define one shared event-reference predicate that allows only usable events in group research metadata and links/steps where required, and either enforce one expanded ID everywhere or preserve all expanded IDs consistently. Add save/normalize/restore parity tests for failed references and multiple expanded IDs.

### 5. [Medium-Low] Complete-map backups omit `sources` and `demo`, and the README claims capture links are included

**Evidence**

- `mapFile` returns only format, version, events, groups, notes, hidden, expanded, links, positions, name, steps, and pasted (`packages/core/map-file.mjs:96-101`). `restoreMap` returns only events, groups, notes, links, positions, hidden, steps, pasted, expanded, and name (`:261-262`). Top-level `sources` and `demo` are absent from both.
- Probe: a state with `sources: [['cap-1', 'https://sqlite.org/wal.html']]` and `demo: true` passed `validSavedMap: true`; `mapFile` and `restoreMap` both had `sources` and `demo` as `false`/absent.
- README says the complete map backup includes “capture links when present” (`README.md:89`).

**Impact:** Restoring a complete map drops capture-link provenance and the sample-day flag. The documented backup contract is false. Capture links are used as UI metadata, so this is currently more a data-integrity/documentation gap than a visible crash.

**Recommendation:** Include validated `sources` and `demo` in version-2 backups and restore them with the same limits as normalization, or explicitly change the backup contract and README to say those fields are not backed up.

### 6. [Medium-Low] `insights()` still depends on event order and can report the wrong open questions

**Evidence**

- `analyzeDay` now sorts usable events before analysis (`packages/core/day.mjs:365`), but `insights()` takes `events` as given and builds `covered` in input order (`packages/core/day.mjs:474-533`). The workspace calls `insights(state.events, …)` directly (`apps/day/day.mjs:680`, `:707`), and `normalizeStoredMap` preserves the saved event array order (`apps/day/map-model.mjs:103-130`).
- Probe with one group containing search `best laptop for robotics` plus two result pages:
  - sorted events: `open: []`, `nextActions: []`;
  - reversed events: `open: ['best laptop for robotics']`, `nextActions: ['Revisit “best laptop for robotics” — still open.']`.
  The only difference was input order.

**Impact:** Legacy or imported saved maps with out-of-order events can show stale “Searches without a saved source” messages and wrong Resume next actions, even though the same map analyzes correctly under `analyzeDay`.

**Recommendation:** Sort a copy of events by time with an id tie-breaker at the start of `insights()`, and make the UI pass sorted events. Add an order-independence regression for `insights()` and the Insights/Resume views.

### 7. [Low-Medium] The development scorer treats failed backup rows as unowned and rejects valid maps with failed events

**Evidence**

- `groupingInvariantProblems` requires every ID in `events` to be owned by a group (`eval/runner.mjs:27-70`), including failed events. `scoreScenario` marks `invariantOk` false when any event is unowned (`:76-81`).
- Probe: events `[usable v0, failed v1]`, groups `[{id:'g0', ids:['v0']}]` returned `['event v1 is not owned by any group']` and `pass: false`, `strictPass: false`, `invariantOk: false` for a row that should pass.
- This conflicts with the core contract: `analyzeDay` deliberately keeps failed rows out of groups (`packages/core/day.mjs:367-370`), and valid backups keep failed rows ungrouped (`packages/core/day.mjs:88`, `packages/core/map-file.mjs:220-238`).

**Impact:** The exported scorer cannot score valid maps that contain failed rows, so future benchmark/adversarial fixtures with failed backup rows will report false invariant failures. Current benchmark fixtures contain no failed rows, so the baseline is unaffected today.

**Recommendation:** Define ownership over usable events only (or explicitly allow unowned `failed: true` rows), and add an adversarial test with a failed backup row. Keep dangling IDs and multiple ownership errors strict.

### 8. [Low-Medium] Topic clustering still splits one cross-institution topic into several themes

**Evidence**

- `community-college-transfer` rows are all expected group `transfer` (`eval/scenarios.mjs:95-103`), with expected group count 1. Actual `analyzeDay` output was three topic groups: `Scholarship` (`v3`, `v5`), `Transfer` (`v0`, `v4`), and `SMC` (`v1`, `v2`); loose contains the Wikipedia detour. The runner reports `fragmented: 1`, `groupCount 3 / expected 1`, and `strictPass: false` while legacy `pass: true`.
- `clusterTopics` uses greedy average linkage at `THRESHOLD = 0.38` (`packages/core/cluster.mjs:195-285`), and `phraseCandidates` requires repeated adjacent phrases across distinct URLs (`packages/core/topics.mjs:73-102`). The shared transfer theme is split by institution-specific terms (`SMC`, `scholarship`).

**Impact:** A user comparing transfer pathways across colleges gets three small themes instead of one research thread, weakening recap, options, and next steps. The legacy benchmark masks this as a pass.

**Recommendation:** Improve cross-institution topic grouping when a strong shared subject term (for example `transfer`) appears across all members, or merge topic clusters whose shared title/subject links dominate. Add a regression for the transfer scenario and keep detour handling intact.

### 9. [Low] `readDay` coerces boolean, numeric-string, and array times into valid timestamps

**Evidence**

- `readDay` computes `Number(row.time_usec ? row.time_usec/1000 : row.visitTime ?? row.time)` (`packages/core/day.mjs:20`) and accepts it whenever it is a finite positive number below the max date (`:21`).
- Probes: `time: true` produced an event with `time: 1` (1 ms after the Unix epoch); `time: '1700000000000'` produced an event at `1700000000000`. Arrays such as `[123]` also coerce through `Number()`.

**Impact:** Corrupted JSON rows can become artificial 1970 visits, distort chronological grouping, and fail downstream expectations that event times came from valid timestamps.

**Recommendation:** Require a finite numeric primitive (or a strict decimal digit string only for formats that actually need it), reject booleans/arrays/objects, and add malformed-time import regressions.

## Test and scoring weaknesses

- `sqlite-debugging` has conflicting expectations: its comment says `2 groups (wal/isolation vs forum/python)`, the `add()` call uses expected group count `3` (`eval/scenarios.mjs:9-16`), and every non-detour row uses the same `expectedGroup: 'sqlite'`. With all rows in one expected group, any two-group split is counted as `fragmented`, while the expected count requires 3 non-loose themes; the scenario cannot satisfy both strict checks as written.
- `eval/runner.mjs` `rowEvent()` matches rows by canonical URL without using row time and takes the first unused URL match (`eval/runner.mjs:19-25`). Current fixtures have no duplicate URLs, but a future revisit scenario with the same URL at different times can be attributed to the wrong event. `runner-heldout.mjs` already uses closest-time matching.
- Held-out legacy `pass` still treats a missing row as covered (`cov = (nonDetour - looseNonDet) / nonDetour`, while only `strictCov` subtracts `missingNonDet`; `eval/runner-heldout.mjs:64-74`). This is documented and intentional for the 25/0 baseline, but it means the legacy gate cannot detect missing rows by itself.
- The 43 core regressions do not cover: rule-vs-research precedence, `insights()` input order, failed-event references in saved maps, expanded-count parity, backup `sources`/`demo`, `readDay` boolean/string times, or `scoreScenario` with failed rows.

## Verified clean areas

- `node eval/core-regressions.mjs` passes all 43 checks, including the seeded 100-case analysis/partition/restore fuzz loop.
- The development benchmark stays at 121 total / 21 failed / 100 passed, with `strictPass` 97, `groupCountOk` 110, and 0 ownership-invariant failures in the current run.
- Held-out remains at 25 total / 0 failed, with `strictFailed 1` and `missing 1` (`academic-transformers`).
- `analyzeDay` sorts a normalized copy chronologically with an id tie-breaker; same-timestamp reversed probes produced identical groups.
- Shared capture policy still blocks the tested private hosts and routes, keeps tested public docs and how-to profile pages allowed, and canonical URL checks reject malformed/unsafe URLs.
- `linksFromText` parses multiple URLs per line, counts dropped HTTP/blocked links, and preserves balanced parentheses from existing regressions.
- Existing save/restore checks pass for canonical, failed, URL-only, and reopenUrl-only events; the findings above are the remaining contract edges.

## Unverified and limits

- No Chromium or Chrome runtime, service worker, or browser DOM was available; browser rendering, touch, focus, and extension messaging were not executed.
- I did not run `npm test`, release packaging, `eval/release.mjs`, `eval/perf.mjs`, or anything that writes `dist/`, by audit assignment. The full delivery gate and performance timing were not independently measured here.
- Node 20/GitHub Actions CI was not run locally. Local checks used Node v24.22.1 and npm 11.19.1.
- Grouping quality was tested against the existing 121 development and 25 held-out fixtures plus targeted probes; no long-duration or low-memory stress run was performed.
