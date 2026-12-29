# Thread Round 8 Core Audit

Scope: HEAD `494df61` on branch `freebuff/53da34a7453332e17f8f4e82`, 2026-12-29. This is a fresh, read-only audit of `packages/core/*` and the core-facing contracts it shares with saved-map validation and normalization (`apps/extension/store.mjs`, `apps/day/map-model.mjs`). I inspected the current files directly and used isolated probes in `/tmp`; earlier audit reports were not used as proof. Node is v24.22.1 and npm is 11.19.1. No Chromium or Chrome binary is installed. I did not edit product code, tests, or fixtures. Only `audit/round8-core.md` was written.

## Commands and probes run

| Check or probe | Observed result |
| --- | --- |
| `node scripts/check.mjs` | Exit 0. `check passed: 55 modules, 140 local imports, 11 HTML assets, 4 JSON files, 7 manifest assets, model assets OK`. |
| `node eval/core-regressions.mjs` | Exit 0. `core regressions passed: 49`; pivot timings 29 ms varied, 205 ms identical. |
| Seeded analyzeDay/backup/restore/normalize/valid fuzz (`/tmp/core-fuzz.mjs`) | 2,000 cases; 0 failures. Every produced map passed `mapFile` -> `readDay` -> `restoreMap`, `normalizeStoredMap`, and `validSavedMap`. |
| Second analyzeDay fuzz (`/tmp/core-fuzz2.mjs`) | 786 analyzed cases with searches, rules, failed rows, descriptions, headings, and corrections; 0 exceptions; 0 partition, group-count, normalize, validation, or restore failures. |
| `restoreMap` mutation probe | 1,000 single-value mutations of a valid backup: 0 TypeErrors, 788 friendly `Thread map` errors, 181 accepted, 0 other errors. Separate direct-call probe with `[null]` and `[undefined]` fresh-event lists gave TypeError (finding 8). |
| Metadata contract matrix (`/tmp/core-meta.mjs`) | Confirmed the losses and mismatches in findings 4 and 5. |
| Privacy URL probes | Confirmed the captured private-activity URLs in finding 1 and the `.hr`/`.chat` false positive in finding 2. |
| Scope limits | I did not run `npm test`, `eval/runner.mjs`, `eval/runner-heldout.mjs`, `eval/perf.mjs`, packaging, or release checks under the audit assignment. |

## Findings

### 1. [Medium] Private activity, dashboard, and member-portal pages are still captured

The capture policy misses common own-activity and account pages. Both basic and rich capture keep them, so `readDay(..., rich=false)` also imports them from history files.

**Evidence**

- `privateHost` (`packages/core/capture.mjs:6`) has no `dashboard`, `dash`, `console`, or health-insurer member label. `privatePath` (`:8`) has no `history`, `viewingactivity`, `watchlist`, `collection`, `trips`, `wishlists`, `subscriptions`, or `privacy` terms.
- `sanitizeProjectUrl` only rejects a URL when one of those rules or `privateAddressPath` matches (`capture.mjs:171`).
- Probe: all of these returned the same non-null reopen URL from `sanitizeProjectUrl`, `researchAddress`, and basic `readDay`:

```text
https://www.youtube.com/feed/history
https://www.youtube.com/feed/subscriptions
https://www.netflix.com/viewingactivity
https://www.amazon.com/gp/history
https://open.spotify.com/collection/tracks
https://dashboard.stripe.com/
https://my.cigna.com/
https://www.airbnb.com/trips
```

- Additional probes also passed: `https://www.youtube.com/feed/library`, `https://www.netflix.com/YourAccount`, `https://www.booking.com/mybookings.html`, `https://dash.cloudflare.com/`, `https://console.cloudflare.com/`, `https://dashboard.render.com/`, `https://app.supabase.com/`, `https://my.uhc.com/`, `https://www.airbnb.com/wishlists`, `https://www.etsy.com/your/favorites`, `https://www.figma.com/files`, and `https://www.canva.com/folder/abc`.
- `withheldRule()` reports `address` for these URLs, not `account` or `health`.
- Basic-mode `readDay` returned one event with `url: 'https://www.youtube.com/feed/history'` and the same for the other seven probe URLs. Rich capture is opt-in, but the basic privacy filter is the fallback for Chrome history and JSON imports.

**Impact:** Watch history, subscriptions, viewing activity, shopping history, saved music, trips, billing dashboards, and health-plan member pages can enter saved maps and backups, including when rich capture is off.

**Recommendation:** Add host/path rules for known self-activity routes (for example YouTube `/feed/(history|subscriptions|library)`, Netflix `/viewingactivity` and `/YourAccount`, Amazon `/gp/history`, Spotify `/collection/`, IMDb `/list/watchlist`, Airbnb `/trips` and `/wishlists`, Booking `/mybookings`), private dashboard host labels (`dash.`, `dashboard.`, `console.` where not a docs host), and known member-portal host labels such as `my.` health-insurer hosts. Prefer host/path-specific rules over generic words so public history and travel articles stay usable. Add allow/block probes for each family.

### 2. [Medium-Low] Host-label rules match public TLDs and block all `.hr` sites

`privateHost` applies its label list to every dot-separated part of the hostname, including the final TLD. Because `hr` is in the list, every Croatian `.hr` domain is treated as a private host.

**Evidence**

- `privateHost` includes `hr` and `chat` (`packages/core/capture.mjs:6`); the regex is `(?:^|\.)(?:...|hr|...)(?:\.|$)`, so it matches `example.hr` and `example.chat`.
- Probe: `sanitizeProjectUrl` and `researchAddress` returned `null` and `withheldRule` returned `account` for:

```text
https://www.example.hr/               -> null, rule account
https://example.hr/blog/guide         -> null, rule account
https://example.chat/guide            -> null, rule account
https://example.bank/                 -> null, rule account
https://example.health/               -> null, rule health
https://example.insurance/            -> null, rule account
```

- `readDay([{url:'https://www.example.hr/blog/guide', pageTitle:'Croatian guide', time:...}])` threw `No eligible pages`.
- `https://hr.example.com/guide` is also blocked; that subdomain case may be intended for human-resources pages, but a country-code TLD is not a private subdomain.

**Impact:** All public Croatian web pages, and public sites on generic TLDs such as `.chat`, are silently skipped. The `.hr` block is a clear overblocking regression.

**Recommendation:** Match private labels only outside the final TLD label, or compare labels explicitly while treating the TLD separately. Keep required blocks for `.bank`/`.insurance` only if those TLDs are intentionally blocked. Add regressions for `example.hr` (allowed) and `hr.example.com` (decision recorded).

### 3. [Medium-Low] `analyzeDay` drops research comparison `recap.options`

Research groups created by `inferResearch` include `recap.options` for undecided comparisons. `analyzeDay` copies most recap fields but omits `options`, even though `cleanAnalysis` and backup restore support that field.

**Evidence**

- `inferResearch` sets `recap.options` for an undecided comparison (`packages/core/research.mjs:140-143`).
- `analyzeDay` builds `group.recap` from `goal`, `status`, `statusText`, `question`, `shift`, `found`, and `connections` only (`packages/core/day.mjs:424`); there is no `r.options`.
- `cleanAnalysis` already sanitizes `r.options` (`day.mjs:352-354`), and `restoreMap` restores it (`packages/core/map-file.mjs:230`).
- Probe with search `asana vs trello`, page `Asana pricing plans`, and page `Trello pricing plans`:

```text
inferProjects: kind=research-memory, recap.options=["Asana","Trello"],
               status="undecided"
analyzeDay:    kind=research-memory, recap={goal, statusText, question, status:"undecided"}
               (no recap.options)
```

**Impact:** Generic comparison research loses its pair of option names before the UI sees it. Rule-based comparisons keep `group.options`, but research-memory comparisons lose their options on every analysis and saved map.

**Recommendation:** Copy validated `r.options` into `group.recap` in `analyzeDay`, and add a core regression for a non-rule comparison such as the Asana/Trello probe.

### 4. [Medium-Low] `recap.connections[].other` target rules disagree across validation, normalization, and backup restore

The three saved-map paths allow or resolve different targets for connection `other`. A map can pass save validation but lose the target on reload, fail its own backup restore, or restore a connection to a failed event.

**Evidence**

- `validSavedMap` allows any target in `knownTargets` = usable events + groups + notes (`apps/extension/store.mjs:377`, check at `:445`).
- `normalizeStoredMap` resolves `other` with `resolveGroupRef`, which only keeps group IDs and deletes everything else (`apps/day/map-model.mjs:270`, `:406-409`).
- `restoreMap` resolves `other` with `ref()`, which accepts events, groups, notes, and failed events; it also processes connections before note IDs are registered (`packages/core/map-file.mjs:226`, note registration at `:250`).
- Probe on a valid raw map with groups `g0` (usable `v0`) and `g1` (usable `v1`), note `n0`, and failed event `v2`:

```text
other=g1 (group):       valid=true  normalize keeps g1   restore keeps g1
other=n0 (note):        valid=true  normalize drops      restore throws Invalid map
other=v1 (usable page): valid=true  normalize drops      restore keeps v1
other=v2 (failed page): valid=false normalize drops      restore keeps v2
other=g0 (self):        valid=true  normalize keeps g0   restore keeps g0
other=missing:          valid=false normalize drops      restore throws Invalid map
```

**Impact:** A valid saved map with a note or usable-event target changes after reload and cannot be backed up and restored. A malformed backup with a failed-event target restores a map that fails `validSavedMap`. Self-targets are also preserved unchecked.

**Recommendation:** Define one target rule for connection `other` (theme/group only is the natural contract). Apply the same rule in `validSavedMap`, `normalizeStoredMap`, `restoreMap`, and `mergeFragmentProjects`. If notes are intended targets, register note IDs before reading groups in `restoreMap`; also reject self-targets consistently and test all target kinds.

### 5. [Low-Medium] Valid saved maps silently lose facts, sections, and option references on backup restore

`validSavedMap` and `normalizeStoredMap` accept both `ids` and `sourceIds` reference aliases. `restoreMap` reads only one alias in several places and drops metadata when that alias is empty or missing, even for maps that pass validation and normalization.

**Evidence**

- Facts use only `f.ids` (`packages/core/map-file.mjs:180`); sections prefer `s.sourceIds` when present (`:188`); options read only `o.sourceIds` (`:240`); next-question uses `q.ids` (`:199`).
- Normalization accepts and repairs these shapes (`apps/day/map-model.mjs:307`, `:338`); `validSavedMap` accepts empty reference lists and missing aliases (`apps/extension/store.mjs:389-438`).
- Probe on a base map that passes `validSavedMap` and `normalizeStoredMap` (`rawValid=true`, `normValid=true`), then `mapFile` -> `readDay` -> `restoreMap`:

```text
fact {ids:[], sourceIds:['v0']}        -> restored facts: []
section {ids:['v0'], sourceIds:[]}     -> restored sections: []
section {id,title} only                -> restored sections: []
option {id,title,ids:['v0']}           -> restored option: {id,title} (ids lost)
nextQuestion {text,sourceIds:['v0']}   -> normalized/restored ids: [] (sourceIds kept)
event tabId=7                          -> restored event has no tabId
```

- The `tabId` loss comes from the backup event whitelist (`packages/core/map-file.mjs:73-84`), while normalization and `validSavedMap` preserve `tabId`.

**Impact:** A map accepted by save validation and normalization can change silently after a backup round-trip. Sections and facts can disappear entirely, and option citations are lost.

**Recommendation:** Use one shared helper to read reference lists (`ids` or `sourceIds`, merging when both are arrays), apply it identically in validation, normalization, `restoreMap`, and analysis output, and decide whether `tabId` belongs in backups or should be stripped everywhere. Add round-trip parity tests for each shape above.

### 6. [Low-Medium] Crafted correction maps can mutate local record prototypes through `__proto__`

`sanitizeCorrections` copies entries into plain `{}` objects by assignment. A `__proto__` key from parsed JSON invokes the prototype setter on the new notes map (and similar maps), letting a malformed corrections object inject inherited per-visit notes.

**Evidence**

- In `packages/core/projects.mjs:34-53`, `assignments`, `titles`, `notes`, `points`, and `branches` are created as `{}` and filled with `obj[id] = ...`. For notes, the value is an object (`:53`), so `notes['__proto__'] = {...}` changes the prototype instead of creating a data property.
- Probe: normal analysis of two SQLite pages forms the rule group `SQLite transactions and locking` with `v0` and `v1`. With a corrections object built from:

```json
{"notes":{"__proto__":{"role":"Blocked","v0":{"role":"Blocked"}}}}
```

the result becomes one `loose` group with `ids: ["v0","v1"]`; the rule group disappears because `notes['v0']` inherits `{role: 'Blocked'}` from the mutated prototype. `Object.keys(notes)` reports only `["__proto__"]`.

- `assignments['__proto__'] = [...]` similarly changes the prototype to an array; `points['__proto__'] = [...]` changes it to an array.

**Impact:** Corrections loaded from saved data or another caller can silently block or alter visits despite strict validation of other malformed fields. Normal UI-generated corrections do not create these keys.

**Recommendation:** Build these maps with `Object.create(null)`, or reject any key equal to `__proto__` and create properties with `Object.defineProperty`/`Map`. Add regression tests showing `__proto__` keys are rejected or cannot affect normal event lookups.

### 7. [Low] `readDay` can emit a `time: 0` event that analysis and save reject

`readDay` validates the unrounded timestamp (`time > 0`) and then rounds it with `Math.round` after assigning fields. Positive timestamps below 0.5 ms become `time: 0`, which violates the shared saved-map and `analyzeDay` contract. A malformed `time_usec` also blocks fallback to a valid `time`.

**Evidence**

- Validation at `packages/core/day.mjs:27` checks `time > 0`; the event stores `time: Math.round(time)` at `:47`.
- Probe with `time: 0.4`, `time_usec: 400`, and `time: 1000.4` returned events with times `[0, 0, 1000]`. Passing those events to `analyzeDay` threw `Each visit needs a valid id, time, and page address.`; a map built from them failed `mapFile` -> `readDay` -> `restoreMap`, `validSavedMap`, and `normalizeStoredMap`.
- Probe with a valid `time` plus `time_usec: "1700000000000000"` or `time_usec: true` skipped the row with `No eligible pages`; presence of any non-null `time_usec` takes precedence (`day.mjs:21-23`).

**Impact:** Crafted or unusual fractional timestamps can make an import preview produce events that later fail to save, analyze, or restore. This does not occur for real Chrome timestamps, which are large positive numbers.

**Recommendation:** Round before validating, reject rounded values `<= 0` or `>= 8640000000000000`, and fall back to `visitTime`/`time` when `time_usec` is present but invalid. Add boundary regressions.

### 8. [Low] `restoreMap` throws TypeError for non-object entries in the fresh-event list

`restoreMap` validates the backup file carefully, but dereferences `e.id` for all caller-supplied fresh events before checking their shape.

**Evidence**

- `packages/core/map-file.mjs:123`: `const fresh=new Map(events.map(e=>[e.id,e]));` runs before the shape check loop.
- Probe: `restoreMap(validBackup, [null])` and `restoreMap(validBackup, [undefined])` threw `TypeError: Cannot read properties of null/undefined (reading 'id')` instead of the friendly `Invalid or incomplete Thread map. Open a complete Thread map backup.` error. `restoreMap(validBackup, [1])`, `['x']`, and `[[]]` produced the friendly error.
- The UI passes fresh events from `readDay`, so it does not hit this path today.

**Impact:** Direct callers or malformed event arrays get a raw TypeError and can bypass the friendly validation contract.

**Recommendation:** Check that every fresh event is a non-null object with a string ID and finite time before building the Map, or wrap the Map creation after validation. Add malformed-fresh-event tests.

### 9. [Low] `analyzeDay` accepts malformed or oversized event metadata used by heuristics

`normalizeAnalyzeEvents` validates IDs, times, failed flags, addresses, and text types, but not the other event fields that saved maps and `readDay` bound. Direct callers can pass invalid values that participate in grouping and ranking.

**Evidence**

- `packages/core/day.mjs:227-267` checks `pageTitle`, `title`, `description`, `query`, and `headings` types only; it does not bound them or inspect `activeMs`, `switches`, `titleOverride`, `exactKind`, `rich`, or `captureId`.
- Probe: `analyzeDay` accepted, without error, an event with `description` of 1,000,000 characters, 100 headings of 500 characters, `activeMs: -5`, `switches: 1.5`, `titleOverride: 5`, `exactKind: 5`, `captureId: {}`, and `rich: 'yes'`; one-event analysis returned a normal loose group.
- `research.mjs:88-93` uses `activeMs` and `switches` in attention ranking, and `cluster.mjs:58-70` joins headings into description text. Large or negative values can degrade ranking or work.
- Events from `readDay`, normalization, and the UI are already bounded; this affects direct API callers and malformed in-memory data.

**Impact:** Low-level robustness gap and inconsistent input contract between `analyzeDay` and saved-map validation. No current UI path was found to supply these values.

**Recommendation:** Either reuse the event metadata validation/sanitization rules in `normalizeAnalyzeEvents` (cap/drop invalid fields and reject invalid types) or document that `analyzeDay` accepts only sanitized core events. Add regressions for oversized headings/descriptions and negative or fractional metrics.

## Verified clean areas

- `node scripts/check.mjs` passes: 55 modules, 140 local imports, 11 HTML assets, 4 JSON files, 7 manifest assets, and model assets.
- `node eval/core-regressions.mjs` passes all 49 checks, including backup round-trips, failed-row handling, 100 seeded partition/restore cases, pivots, connection remapping, merge metadata, and rule precedence.
- My 2,000-case seeded fuzz and 786-case randomized analysis fuzz found no partition, duplicate-owner, missing-owner, normalization, validation, or own-backup restore failure in `analyzeDay` output.
- `restoreMap` mutation fuzzing found no TypeError or non-friendly exception for 1,000 single-value mutations of a valid backup.
- Current capture policy still blocks tested account, credential, banking, health-host, webmail, AI-assistant, LinkedIn profile, library, and documentation-credential paths; public docs topics and the previously added safe-anchor cases remain usable.
- Shared limits and ID safety remain consistent for `analyzeDay` output in the fuzzed cases; group IDs avoid event IDs and `loose` reservation works.
- `linksFromText`, `retain`, `insights` pivot ordering, and `mergeFragmentProjects` preserved their tested behavior in regressions and probes.

## Architectural and test weaknesses

- Reference aliases (`ids` vs `sourceIds`) are interpreted independently in validation, normalization, analysis, and restore. This caused finding 5 and makes future metadata additions likely to drift again.
- Connection target semantics are split across `knownTargets`, `resolveGroupRef`, and `ref`. See finding 4.
- Privacy rules remain a large set of regex heuristics. Missing activity paths (finding 1) and TLD conflation (finding 2) show that host-label lists need structural matching, not only more alternations.
- `analyzeDay` does not share one input schema with `readDay`/saved-map validation (finding 9), so direct callers can pass shapes that the rest of the pipeline rejects.
- `eval/core-regressions.mjs` does not cover research `recap.options` through `analyzeDay`, connection `other` target kinds, `ids`/`sourceIds` round-trip parity, `__proto__` corrections, fractional time rounding, or the private-activity URLs above.
- The workspace UI remains outside this audit; DOM focus, touch, IndexedDB, and visual behavior were not executed. No Chrome runtime is available.

## Missed opportunities

- Add one shared reference-list helper and one shared named-node predicate used by core, `map-model`, and `store`.
- Add a structural host helper that separates subdomain labels from the final TLD and supports documented host/path privacy families.
- Add core tests for the exact probes in findings 1–9. They are small, deterministic, and fit the existing regression style.
- Consider bounding `positions` entry count in validation/normalization; it is currently not capped like other collections (not exploited in probes, noted for future review).

## Unverified limits

- No Chromium or Chrome binary is available. Extension runtime, service worker, popup/welcome/Projects DOM, IndexedDB, focus, touch, and visual layout were not executed.
- I did not run `npm test`, `eval/runner.mjs`, `eval/runner-heldout.mjs`, `perf`, packaging, or release gates under this audit assignment. The full baseline gate and held-out run remain for the parent delivery verifier.
- Probes are synthetic and small; no long-duration memory or performance stress beyond the existing regression timings was performed.
- Local probes used Node 24.22.1 and npm 11.19.1; Node 20 and GitHub Actions were not run.
