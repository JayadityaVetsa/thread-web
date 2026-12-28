# Thread Round 5 Independent Verification

Scope: round-5 audits at `0298dd1` (based on `7aba1b9`) and fix commits through `29820ee` on branch `freebuff/53da34a7453332e17f8f4e82`. Fresh independent verifiers reviewed the changes without implementation ownership. Verification used Node v24.22.1 and npm 11.19.1. No Chromium or Chrome binary was available, so real browser and extension runtime behavior was not executed.

## Independent passes

- First pass at `611a933` (after `6ce0a51`, `31ae3cc`, `e3e974a`, `611a933`): three independent verifiers reviewed core/extension, UI/tooling, and serialized delivery gates. All gates passed and baselines held. They found six remaining defects: duplicate-title benchmark rows reused one matched event; 180-to-600-character event titles shortened after backup restore; mixed HTTPS/HTTP pasted lines did not count dropped HTTP links as skipped; URL-only legacy events rendered broken citation links; resume focus restoration could target closed-details or reshuffled step controls; and computed dynamic imports beginning with a string literal bypassed the fail-closed runtime policy. Follow-up `29820ee` fixed them with regressions.
- Second pass at `29820ee`: a fresh verifier reran the serialized delivery gates and targeted probes for all six fixes. No remaining defect was found in scope. Every targeted probe passed: duplicate-title missing rows count as missing, 285-character titles survive restore, mixed HTTP links count as skipped, computed leading-string imports are flagged, and citation/focus source paths use the safe contracts. Real DOM focus behavior was not executed.
- Delivery gates ran serially; no concurrent package builds used `dist/`.

## Commands and observed results

| Check | Observed result |
| --- | --- |
| `npm test` at `29820ee` | Exit 0. `check passed: 53 modules, 122 local imports, 11 HTML assets, 4 JSON files, 7 manifest assets, model assets OK`; `extension checks passed`; `heldout total 25 failed 0 strictFailed 1 missing 1`; all 16 regression scripts passed (`core regressions passed: 35`, 25 UI checks); `release checks passed: package 44 files, server allowlist, methods, and Host policy OK`. |
| `node eval/runner.mjs` at `29820ee` | Exit 1 as expected. Total 121, failed 21, passed 100; extra metrics `strictPass` 97 and `groupCountOk` 110. |
| `node eval/runner-heldout.mjs` at `29820ee` | Exit 0. `heldout total 25 failed 0 strictFailed 1 missing 1`; strict detail `academic-transformers strictCov 0.50 missing 1 loose 1 det 1.00 grp 1 / 1`. |
| `node eval/core-regressions.mjs` at `29820ee` | Exit 0, 35 checks passed. |
| `node eval/ui-regressions.mjs` at `29820ee` | Exit 0, 25 checks passed; UI regressions passed. |
| `node eval/extension.mjs` at `29820ee` | Exit 0, extension checks passed. |
| `node eval/tooling-regressions.mjs` at `29820ee` | Exit 0, tooling regressions passed. |
| `node eval/keyboard.mjs` at `611a933` | Exit 0; keyboard check passed. |
| `node eval/perf.mjs` at `611a933` | Exit 0, no threshold. Timings were noisy under shared load: N=2000 varied about 49.7 s, shared-vocabulary about 52.7 s, search-heavy about 7.3 s. Not rerun at `29820ee`; no speed claim is made. |
| Scenario round-trip probe at `611a933` | 146/146 scenarios (121 development, 25 held-out) passed raw `validSavedMap`, `normalizeStoredMap`, normalized `validSavedMap`, `mapFile`, and `restoreMap` with 0 failures. |
| Follow-up probes at `29820ee` | Duplicate-title missing row: `tp 1`, `missing 1`, `pass false`; canonical URL with rewritten title still scores `tp 2`, `missing 0`, `pass true`. A 285-character title survives `readDay` -> `analyzeDay` -> `mapFile` -> `readDay` -> `restoreMap`; an oversized title truncates to 600. Mixed HTTPS/HTTP and HTTP-first lines return only HTTPS events with `skipped: 1`. Leading-string computed imports return `<computed dynamic import>`; static parenthesized and template imports still pass. |
| `node scripts/package-extension.mjs` at `29820ee` | Exit 0. 44 files, 8.16 MB, 7 manifest assets, 29,528 model tokens, 41 local imports, 11 HTML assets, `LICENSE` included. Top level: `LICENSE, apps, index.html, manifest.json, models, packages`. On-disk check: 44 files, 0 symlinks; no hidden, dev, log, markdown, or secret content. |
| Server probe at `29820ee` | Temp-fixture `PORT=0` reported port `38433`; `/`, `/apps/day/x.js`, `/models/target.txt`, `HEAD /`, `Host: localhost`, and valid `Host: [::1]:38433` returned 200; `/README.md`, traversal paths returned 404; symlink escape returned 403; foreign Host returned 403; `POST /` returned 405; malformed `Host: [::1]evil.com` and `Host: [::1]evil.com:80` returned 403. |

## Test integrity

- Development benchmark scenarios and thresholds are unchanged. The baseline remains 121 total / 21 failed / 100 passed. The Wikipedia detour fix removes contamination from `shopping-comparison` and raises `groupCountOk` from 109 to 110; that scenario still fails on the loose `ThinkPad X1` row.
- Held-out scenario data is unchanged. The legacy 25/0 rule is preserved; strict and missing metrics are reported separately, with one missing non-detour `academic-transformers` row.
- Core regressions grew from 24 to 35 checks and UI regressions from 21 to 25 checks. Extension and tooling checks gained allow/block probes, malformed storage/map cases, manifest/CSP policy cases, symlink checks, computed import cases, and bracketed Host coverage.
- No product threshold, privacy allowlist assertion, or benchmark scenario was weakened.
- The follow-up verifier found and fixed six gaps in the first implementation, including a vacuous duplicate-title scoring path and a title-length mismatch between save validation and restore.

## Round-5 findings confirmed fixed

- **Privacy and capture:** private Google services (`pay`, `myactivity`, `takeout`, `passwords`, `one`, `keep`, `tasks`, `meet`, `messages`, `wallet`, `security`) are blocked; docs `.html`, readthedocs, public `settings`, and `users` paths are allowed while credential/account paths stay blocked; malformed stored maps, events, steps, and retention are safe; badge and storage-change errors are caught; popup keeps the persistent warning dismiss control; errors use alert roles; welcome, Projects, and README disclose the 2,000-visit cap.
- **Core analysis:** Wikipedia detours leave rule themes; pages visited shortly before a search join a compatible research group; rich `custom-*` assignments stay collections; corrections validate with friendly errors; URL-only events work in related-page results; the `loose` event ID is rejected; malformed titles fall back to URL titles; multiple URLs per line parse and dropped HTTP or blocked links count as skipped; the scorer matches canonical URLs and does not reuse matched duplicate-title events.
- **Map invariants:** reserved prototype-key and `loose` IDs are rejected; shared event/source limits are enforced by save validation and normalization; event titles up to the shared 600-character limit survive restore; normalized legacy event and top-level fields stay save-valid; self-links, duplicate hidden IDs, unknown position keys, and oversized sources are rejected or normalized; 146/146 scenario maps round-trip.
- **UI:** reserved IDs and own-property layout lookups are safe; overlapping pinned nodes stay fixed; failed IndexedDB cleanup no longer blocks a map switch; main-sheet and resume focus restoration uses owner context, closed-details guard, and fallback; `locate` persists expanded state with undo; stale async dialog errors are ignored; required fields show validation feedback; library/home entries use cached normalized data; URL-only duplicates are detected; touch pinch restores pan and saves undo; library summary uses normalized title and earliest time; `#captured`/`#sample` hash changes reuse the workspace flow; URL-only citations use `eventUrl`.
- **Tooling and release:** runtime symlinks are rejected by check, package, and release; manifest policy rejects resource exposure, external messaging, developer pages, URL overrides, side panels, and CSP weakening; computed dynamic imports fail closed including leading-string expressions; bracketed IPv6 Host headers are strictly validated; release symlink checks use a temp fixture; interstitial, privacy, and dedup regressions assert exact outcomes; package and server checks pass.

## Remaining gaps

- Real Chrome service worker startup, alarms, `chrome.storage` quota/session behavior, popup, welcome, Projects rendering, permission prompts, IndexedDB UI, touch gestures, modal focus behavior, hash navigation, and visual layout were not executed. No browser-runtime or visual claim is verified.
- GitHub Actions CI and Node 20 were not run locally. Local checks used Node 24.22.1 and npm 11.19.1.
- The tokenizer remains a heuristic rather than a full JavaScript parser, so unusual future syntax may need explicit handling.
- The development benchmark remains red with its documented 21 failures. The quality metrics are reported but do not change the legacy pass rule.
- The round 6 architecture refactor for shared capture/URL helpers, per-visit deletion, drag-and-drop import, shared extension page helpers, and browser DOM tests remains open.
