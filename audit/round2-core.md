# Round 2 Core and Import Audit

Scope: current HEAD `08ac18b`, `packages/core`, import behavior in `apps/day/day.mjs` and `apps/extension/projects-capture.mjs`, and core test/perf scripts. This audit is read-only except for this report. No Chromium is installed; no browser or extension runtime was tested.

## Tests run

| Command | Observed result |
| --- | --- |
| `node eval/runner-heldout.mjs` | Pass: 25/25 |
| `node eval/core-regressions.mjs` | Pass: 6 checks (pivot timings varied 24 ms, identical 213 ms) |
| `npm run test:regression` | Pass: exit 0, 14 scripts including `core-regressions` |
| `node eval/runner.mjs` | Exit 1: 121 total, 21 failed, 100 passed. Same baseline recorded in `audit/fixes.md`. |
| `node eval/perf.mjs` | N=50 analyze 53 ms, N=100 37 ms, N=500 221 ms, N=1000 800 ms |
| Node 2,000-event probes | Perf-like 2,473 ms; unique loose titles 1,668 ms; shared small vocabulary 3,478 ms; 2,000-search `insights` 572 ms |
| Seeded synthetic fuzz (400 cases) | 136 maps failed their own backup restore: 73 had overlapping groups and 74 had ungrouped events (106 non-pasted failures, 30 pasted failures) |

## Findings

### 1. [High] `analyzeDay` groups are not a partition, so everyday maps can fail their own backup restore

Two independent paths leave usable events out of groups or in more than one group. `restoreMap` rejects both cases (`packages/core/map-file.mjs:85-91` rejects duplicate membership; `:156-157` requires every non-failed event in a group).

- **Events claimed by two rules.** Rules are evaluated against all rows before earlier claims are removed (`packages/core/projects.mjs:116-157`). An event matching two anchors is placed in both projects. Minimal repro: visit `https://example.com/keyboard-sqlite` ("SQLite keyboard"), `https://example.com/other-page` ("SQLite transactions locking"), and `https://example.com/third-page` ("Keyboard switches"). Output is `g0 Keyboard comparison [v0,v2]` and `g1 SQLite transactions and locking [v0,v1]`; `v0` appears twice. Exporting the map and restoring it throws `Invalid or incomplete Thread map. Open a complete Thread map backup.`
- **Duplicate loose URLs lose events.** Loose URLs are deduplicated only while building the final `loose` group (`packages/core/day.mjs:199-206`). Duplicate visits with titles shorter than 3 characters, or pasted duplicates that do not enter `groupReadingList`, leave one event in no group. Minimal repro: two visits to `https://example.org/notes/alpha-gardening` titled `X` produce `loose [v0]` while `v1` is ungrouped; the backup fails restore with the same error.

The 400-case fuzz confirmed both paths are common, not corner cases: 136/400 generated maps could not be restored from their own backup. Overlaps also double-count visits in group lists, break `detach()` (which removes from only the first matching group), and make `insights` ownership depend on group order.

**Recommended fix:** enforce one owner per non-failed event inside core. Process rules sequentially and exclude rows already claimed by an earlier automatic rule from later `anchors` and `context` unless explicitly assigned. Never drop loose duplicates without also removing them from the saved event set, or keep them in `loose` and dedupe only at render time. Add invariant tests: every non-failed event appears in exactly one group, group IDs are unique, no group is empty, and a state built from `analyzeDay` always restores.

### 2. [Medium] Fragment merges drop recap findings and options from the absorbed project

`mergeFragmentProjects` copies a missing recap only when `keep` has none; when both have recaps it merges only `connections` (`packages/core/cluster.mjs:367-381`). It copies options only when `keep.options` is empty (`:383`). A probe with two equal-size `research-memory` projects where A has goal "Goal A"/found "Found A" and B has goal "Goal B"/found "Found B"/option `x` returns only A's found text, goal "Goal A", and `options: []`. Drop-side goal, question, status text, found items, and non-empty options are lost. This is content loss even though the earlier regression covers sections, next question, and connections.

**Recommended fix:** merge `recap.found` by text/source, prefer non-empty `goal`, `question`, `status`, `statusText`, `shift`, and union `options` by id; keep the existing self-connection cleanup. Add a regression with non-empty recap/options on both sides.

### 3. [Medium, privacy] Rich-off capture setting is ignored for file and Chrome-history imports, and blocked search rows retain query data

The extension redacts stored search terms when rich capture is off (`apps/extension/store.mjs:201-246`, `redactRichEvents` at `:100`), but the import paths pass only excluded hosts: file upload calls `preview(data, await exclusions())` (`apps/day/day.mjs:981`) and Chrome history import calls `preview(rows, await exclusions(), false, true)` (`:853`). `preview` passes that to `readDay`, which unconditionally calls `researchAddress` (`packages/core/day.mjs:22`). Probe: `readDay([{url:'https://www.google.com/search?q=private+term', pageTitle:'private term', time}])` returns `query: 'private term'`, so a user with rich capture off still gets search terms from a Takeout/Chrome-history file saved into the map.

A related leak exists for blocked rows. A history row with a Google query and an interstitial title yields `{failed:true, query:'private term', title:'private term', reopenUrl:null, url:'https://www.google.com/search?q=private+term'}`. `backupEvent` copies `e.url` (`packages/core/map-file.mjs:26-30`), so the failed row still carries the query URL into preview and exported backups, even though `reopenUrl` is null.

**Recommended fix:** pass the current rich-capture setting into `preview`/`readDay` (or apply `forgetResearch` before saving) for file and history imports; for failed rows, clear `query`, `url`, and query-derived titles, keeping only a safe base address. Add tests for rich-off imports and failed search rows.

### 4. [Low/Medium] Backup round-trip loses `captureId`, so restored maps stop protecting raw capture events

`backupEvent` stores only `url`, `reopenUrl`, `title`, `time`, `failed`, parent links, and `EVENT_FIELDS` (`packages/core/map-file.mjs:24-30`); `captureId` is absent. `readDay` adds `captureId` only when `native` is true (`packages/core/day.mjs:31`), and backup restore calls it with `native=false`. `mapKeptIds` protects raw capture events only through `byId.get(id)?.captureId` (`apps/extension/store.mjs:162-189`). Probe: an exported event with `captureId: 'cap-123'` and `titleOverride: 'My desk'` restores with `captureId: undefined`, so the extension retention keep-set loses that page after a backup restore. The saved map itself remains intact.

**Recommended fix:** preserve a safe `captureId` in backup v2 and restore it, or make `mapKeptIds` match restored events by clean reopen URL plus time; add a round-trip retention test.

### 5. [Medium/Low, performance and architecture] Maximum-size analysis has no 2,000-event perf case and blocks for 1.7-3.5 s

`eval/perf.mjs` stops at `N=1000` and uses ten repeated title patterns that collapse into one group. Direct 2,000-event probes measured 1,668 ms for unique titles, 2,473 ms for the existing perf pattern, and 3,478 ms for a small shared vocabulary. Analysis runs in a Worker, so the main thread stays responsive, but the dialog only shows a static "Mapping your day" status with no progress or cancellation, and repeated maps redo all embedding work. `insights` at 2,000 searches was 572 ms.

**Recommended fix:** extend the perf script to `N=2000` with varied and worst-case inputs; add a progress/cancel path or elapsed-time status in the Worker UI; consider caching generated vectors/features for repeated pages. This is a missed product opportunity more than a correctness bug.

## Notes and test gaps

- `readDay` failed rows lose their original title (`pageTitle` becomes `info.title`), which is minor data loss folded into finding 3.
- `relatedPages` ranks failed events under a shared `null` URL key; low impact but worth filtering unusable events.
- Existing core tests do not cover the group partition invariant, overlapping rule claims, losing recap fields in merges, rich-off imports, or `captureId` retention. Adding these as regression tests would have caught finding 1 before release.
- `insights` pivot equivalence and 200-pivot cap passed the reference check; performance at 1,200 and 2,000 searches is acceptable relative to the full analysis cost.
- Local server/UI verification was outside this core-only pass; no product files were changed.
