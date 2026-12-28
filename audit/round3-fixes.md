# Thread Round 3 Fix Log and Decisions

Scope: round-3 audits in [round3-extension.md](round3-extension.md), [round3-core.md](round3-core.md), [round3-ui.md](round3-ui.md), and [round3-reliability.md](round3-reliability.md), based on commit `c493862`. The audits were committed at `e147e1d`. Implementation commits are `9f2d3ac` through `b01a7d3`. Fresh independent verifiers reviewed the fixes, found remaining defects, and rechecked the follow-up commits.

## Decisions

- **Sensitive pages stay private, but public pages stay usable.** Capture blocks more account, health, banking, webmail, and cloud console routes. Public documentation paths with chat-like words stay allowed, and public transfer pages stay allowed while the bank host is blocked. Public docs and transfer scenarios keep their pages.
- **Rich capture off keeps safe rows and public identity.** Turning rich capture off keeps safe public parameters such as video, item, or page numbers, and keeps failed rows as blocked rows. It removes search terms and rich fields. Late tab titles can replace provisional raw titles.
- **Capture failures stay visible.** Safe capture errors go to session storage when possible, with local storage as a fallback. They clear after a successful settings, exclude, clear, or explicit dismiss action, and after a maintenance write succeeds. A failed write does not hide the warning.
- **Chrome 109 stays supported.** The cleanup alarm uses the callback form with a Promise fallback. An initial `about:blank` tab update no longer hides the opener link from the next HTTPS page. Folded duplicate visits still prune expired rows.
- **Shared map limits.** Analysis, merge, normalization, backup restore, and save validation use the same limits: 100 sections, 50 facts, 50 options, 50 recap findings, 20 connections, and theme titles up to 600 characters. Maps over a limit are trimmed on load or merge where safe, and rejected by `day:save`.
- **Saved maps keep restore invariants.** Each usable visit belongs to one theme. Failed rows stay in backups and stay out of themes. Legacy maps with overlapping groups keep the first owner; dropped theme references are remapped or dropped. Unassigned usable pages join the reading list. `normalizeStoredMap` repairs legacy shapes, and `validSavedMap` rejects shapes that backup restore would reject.
- **Analysis keeps comparison evidence.** `analyzeDay` rejects all-failed input with a clear error. It keeps comparison options, cross-theme connection targets, and source pages from either theme, including evidence on an "answers" link.
- **The development benchmark policy does not change.** The legacy pass rule stays at 121 total, 21 failed, and 100 passed. The runner exports one real scorer and reports extra quality metrics (`fragmented`, non-loose `groupCount`, `groupCountOk`, `strictPass`). Scenarios and thresholds are unchanged.
- **The preview server and package have release checks.** Loopback binds accept only loopback `Host` headers. `HOST=0.0.0.0` accepts any host unless `ALLOWED_HOSTS` is set. Release checks cover package contents, manifest version, `LICENSE`, local imports, HTML assets, path allowlists, methods, null bytes, traversal, and `Host` policy. CI runs the green gate and a separate package build, with the development benchmark non-blocking.

## Implemented by audit area

| Audit area | Main outcomes |
| --- | --- |
| Extension | Expanded sensitive host and path blocks while allowing public docs and transfer pages; rich-off redaction keeps safe public parameters and failed rows; capture errors use session storage and clear only after success; malformed exclusion lists are rejected; late titles replace provisional titles; folded duplicates prune retention; opener survives an initial non-HTTP update; alarm uses a Chrome 109 callback form; popup and Projects expose error dismiss controls and guard stale loads. |
| Core | Shared limits module; section cap at 100; all-failed input rejected; comparison options, connection targets, and target-theme source pages kept; theme titles up to 600 characters restore; backup restore validates connection targets and source references; search-heavy performance case added; fragment merges respect shared limits. |
| UI | Overlapping legacy maps repair and remap references; failed rows leave themes and unowned pages join the reading list; merged and legacy research lists respect limits; page removal clears every research reference while keeping the goal; backup review counts ignore blocked rows and restore only complete selections; persistent save warning with download and retry; local rollback clears a stale warning; link mode cancels visibly; pinch pan, keyboard pan, modal focus, loader races, stale tab hashes, blocked rows, destructive dialog focus, and history permission warnings fixed. |
| Reliability and tooling | Shared static import and HTML asset checker; package validates version, `LICENSE`, file types, imports, and assets; `eval/release.mjs` release gate; preview server `Host`, method, path, and null-byte checks; real benchmark scorer used by adversarial tests; extra benchmark metrics without changing the 121/21 baseline; CI builds the package separately; docs updated. |

## Independent verification and iteration

- First fresh verification pass at `2462ed8` confirmed the main gates: `npm test` passed, the baseline stayed at 121/21/100, and packaging and server checks passed. It also found real gaps:
  - merging two themes could exceed section and fact limits and then fail backup restore;
  - cross-theme "answers" connections lost target-theme `sourceIds`;
  - some private paths and hosts were still accepted (`portal`, `transfer`, `refill`, hospital routes);
  - normalization and save validation accepted maps that backup restore rejects (unowned usable events, failed rows inside themes, over-limit nested lists);
  - overlap repair could leave stale references to a dropped theme;
  - a local save rollback could leave an active warning with inactive buttons;
  - a `DOMException` from history import could hide the original error and permission warning;
  - destructive dialogs focused the destructive primary button;
  - maintenance could clear a capture error without a successful write.
- Follow-up commits `5ad393c`, `88796bc`, and `b01a7d3` fixed those findings and added regressions. Adding the common `transfer` path term briefly moved the development benchmark to 121/22 because it blocked public college transfer pages. That term was removed and the bank host was blocked instead; the baseline returned to 121/21/100.
- Second fresh verification pass at `b01a7d3` passed all serialized gates and independent probes for every finding above. It found no new regression in `2462ed8..b01a7d3`.
- Initial verification runs in parallel could collide on the shared `dist/thread-extension` folder. A serial rerun passed both times. CI runs one gate and one package build in sequence.

## Verification evidence

- [round3-verification.md](round3-verification.md): independent verification report with commands and results at `b01a7d3`.
- Passing green gate: `npm test` exit 0 (`check` 52 modules, 117 local imports, 11 HTML assets; extension checks; held-out 25/0; all regression scripts; release checks with 44 packaged files).
- Regressions: core 16 checks; UI 11 checks; extension checks pass.
- Development benchmark: `node eval/runner.mjs` exit 1 with the unchanged baseline of 121 total, 21 failed, and 100 passed. Extra metrics: `strictPass` 97, `groupCountOk` 109.
- Packaging: 44 files, 8.12 MB, 7 manifest assets, 29,528 model tokens, 41 local imports, 11 HTML assets, `LICENSE` included.
- Performance: `node eval/perf.mjs` exit 0. At 2,000 events: varied about 2.8 s, shared vocabulary about 5.9 s, search-heavy about 7.4 s. There is no pass/fail threshold.

## Known gaps

- No Chromium or Chrome binary is available. Real service-worker lifecycle, Chrome 109 alarm callbacks, `chrome.storage.session` quota behavior, popup and Projects rendering, permission prompts, IndexedDB UI, touch gestures, modal focus, and visual layout were not executed. No browser behavior is claimed as visually verified.
- The CI workflow was inspected but not run on GitHub Actions or Node 20 locally. Local checks used Node 24.22.1 and npm 11.19.1.
- The shared `dist/thread-extension` output folder is not locked against concurrent local package runs. Serial runs pass.
- The development benchmark still has 21 known failures in unchanged scenarios. Its extra quality metrics cover split themes and group-count drift without changing the legacy pass rule.
- The bundled local embedding model and the preview server remain local-only. The preview server is for development preview, not a production host.
