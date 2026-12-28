# Thread Round 2 Fix Log and Decisions

Scope: round-2 audits in [round2-extension.md](round2-extension.md), [round2-core.md](round2-core.md), [round2-ui.md](round2-ui.md), and [round2-reliability.md](round2-reliability.md), based on commit `08ac18b`. Fixes were implemented in four areas, checked together, and then challenged by independent verification agents with no implementation context. The first verification pass found three remaining defects; those were fixed before a second independent pass.

## Decisions

- **Saved maps stay separate from raw capture.** Turning rich capture off or excluding a site removes matching captured visits, not saved maps or backups. UI copy in welcome, Projects, and the workspace now says this. The user can remove saved pages or erase the map.
- **Imports obey the current rich setting.** Chrome history import, history JSON files, pasted links, and captured visits use `richCapture` for non-backup imports. With rich off, Google searches and pages that need unknown URL parameters or fragments are skipped; only clean addresses, safe titles, and basic fields stay. Complete map backups keep saved searches and research data with an explicit review warning. Filtered backups restore visits only and keep the saved searches inside those visits, but do not restore notes, next steps, or layout.
- **AI-assistant filtering is shared by basic and rich capture.** Exact assistant domains and subdomains are rejected; public hosts such as Meta Stack Exchange and `pi.math.cornell.edu` remain capturable. Public thread paths (`/threads/slug.123`, nested forum paths) stay allowed. Chat paths remain blocked.
- **Rich sections and variants are narrow.** Sections are kept only for the documentation hosts and path shape in `reviewableAddress`. Variants are kept only on `/products/<slug>?variant=<digits>`.
- **Analyzed maps are a partition.** Each usable visit belongs to exactly one group. Automatic rules claim rows once, empty groups are dropped, and loose duplicate visits stay in `loose` so a map always passes its own backup restore.
- **Saved map validation is strict and normalizing is compatible.** `day:save` validates IDs, types, references, and limits. `normalizeStoredMap` repairs legacy shapes before rendering, and every accepted map passes `validSavedMap`. Structural damage shows recovery actions to download a raw copy and start fresh.
- **`npm test` is the green gate.** It runs check, extension, held-out, and all regression scripts. `eval:dev` remains the unchanged development benchmark with its known 121/21 baseline; CI runs the green gate and a non-blocking `eval:dev` step.

## Implemented by audit area

| Audit area | Main outcomes |
| --- | --- |
| Extension | Shared AI filtering in basic and rich mode; strict sections/variants; rich setting applied to history, file, paste, and captured imports; history permission cleanup verified and warning shown; content-aware maintenance compare; serialized startup settings and alarm reconciliation; capture error status surfaced; onboarding actions gated until settings load; stronger `day:save` validation; runtime-only packaging; Chrome 109 minimum. |
| Core | One-owner `analyzeDay` groups, loose duplicates kept, empty groups dropped, failed rows excluded from grouping; fragment merges keep recap fields and options; `readDay` rich flag with safe basic imports; failed rows keep only safe base data; backup v2 keeps validated `captureId`; `relatedPages` skips failed rows; rich-off empty error explains the setting. |
| UI | Dialog/run tokens cancel or ignore stale analysis; close and conflict cancel work; Undo and change toasts wait for `day:save` acknowledgement; manual theme merge keeps sections, recap, questions, options, sources, and facts; legacy map normalization aligned with save validation; boot recovery actions; history warning; search labels and locate notices; toast accessibility and mobile sample actions. |
| Reliability and tooling | `npm test` green gate; CI workflow; runtime-only `scripts/package-extension.mjs` with manifest/model/import checks; loopback `HOST` default with `HOST=0.0.0.0` documented; perf extended to 2,000 varied and shared-vocabulary events; README and eval docs updated; cross-tab listener ignores home screen and demo map. |

## Independent verification and iteration

- First fresh verification pass found: (1) broad AI host/path filtering blocked public hosts such as `meta.stackexchange.com` and nested forum paths in basic mode; (2) `normalizeStoredMap` accepted legacy shapes that `validSavedMap` rejected; (3) Undo announced success before save acknowledgement; plus minor copy issues.
- Follow-up fixes narrowed AI matching to exact domains and allowed thread paths, aligned legacy normalization with the save validator, routed Undo through the acknowledgement guard, corrected filtered-backup/rich-off/error copy, and added regression tests.
- Second fresh verification pass at `8679cb1` passed independent probes: 4,000 mutated legacy maps (all accepted maps passed `validSavedMap`, all rejected shapes showed the friendly boot error); 300 seeded `analyzeDay` partition/backup-restore cases; AI host/path allow and deny checks; rich-off imports, failed rows, exclusions, and `captureId` round-trip. It flagged one remaining low false positive for nested forum paths and minor copy omissions.
- Final hardening after that pass allows nested public thread paths, adds variants to welcome and Projects toggle copy, links the round-2 fix log and verification report from README, and adds a regression URL for nested thread paths.

## Verification evidence

- [round2-verification.md](round2-verification.md): independent release and integration report with exact commands and results at `8679cb1`.
- Passing green gate: `npm test` exit 0 (`check` 49 modules, extension checks, held-out 25/0, all 15 regression scripts).
- Development benchmark: `node eval/runner.mjs` exit 1 with the unchanged baseline of 121 total, 21 failed, 100 passed.
- Packaging: `node scripts/package-extension.mjs` produces 43 files, 8.09 MB, 7 manifest assets, no development or hidden files, no unresolved relative imports.
- Performance: `node eval/perf.mjs` runs through 2,000 events; timing remains multi-second at maximum size and analysis stays in a worker.

## Known gaps

- No Chromium/Chrome binary was available. Real service-worker lifecycle, alarms, popup/welcome/options rendering, `chrome.permissions` prompts/removal, `chrome.storage` quota behavior, IndexedDB UI, and visual layout were not executed. No UI change is claimed as visually verified.
- The CI workflow was inspected but not run on GitHub Actions or Node 20 locally (local verification used Node 24).
- The preview server binds to loopback by default but still accepts foreign `Host` headers. It serves only static runtime files and no data API.
- Two-finger pinch zoom, a persistent retry/clear control for capture error status, a fake-Chrome background harness, and active-map backup in IndexedDB remain unimplemented opportunities.
- The development benchmark still has 21 known failures in its unchanged scenarios.
