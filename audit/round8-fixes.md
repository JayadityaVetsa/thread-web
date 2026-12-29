# Thread Round 8 Fix Log and Decisions

Scope: round-8 audits in [round8-extension.md](round8-extension.md), [round8-core.md](round8-core.md), [round8-ui.md](round8-ui.md), and [round8-reliability.md](round8-reliability.md), based on commit `494df61`. The audits were committed at `effb829`. Implementation commits are `e06322a` (capture), `de564e0` (core), `96028ef` (extension), `fd6d51c` (UI and saved-map contracts), and `dfebbf5` (tooling and scoring).

## Decisions

- **Private names are matched by words, not only separators.** Capture splits camel-case, letter-digit, hyphen, underscore, and common compound names before matching private host labels and path terms. This blocks names such as `/accountSettings`, `/login2`, `/ACCOUNTLOGIN`, `/CUSTOMERPORTAL`, `my-account.example.com`, and `billing-portal.example.com`. Public docs and article slugs keep their existing allow rules.
- **Private activity, dashboard, and member pages stay out of capture.** Watch history, subscriptions, library, viewing activity, shopping history, saved music lists, trips, wishlists, bookings, favorites, file dashboards, and folder pages are blocked. Generic internal host labels `dashboard`, `dash`, and `console` are blocked, as are known health member portals such as `my.cigna.com`, `my.uhc.com`, `my.aetna.com`, and `my.anthem.com`.
- **Host labels do not match the final public suffix.** Private host labels apply only to internal subdomain labels. Public `.hr` and `.chat` sites and `hr.wikipedia.org` stay usable, while `hr.example.com` stays blocked as an HR host. Restricted `.bank` and `.insurance` suffixes remain blocked. Underscore hostnames are rejected by capture, matching exclusion validation. The non-Wikimedia `hr.*` language-subdomain overblock is an accepted conservative tradeoff.
- **Session privacy cleanup fails closed.** Excluding a host clears matching session tab and pending records as well as stored events. Turning rich capture off clears all session tab records. If the session write fails, the worker returns a friendly error, keeps the previous settings and events, and sets the persistent capture warning instead of reporting success. Message senders with a different extension ID are rejected.
- **Settings and title identity are strict.** Settings accept only known fields with valid types: retention values must be numbers in the allowed list, flags must be booleans, and excluded hosts must validate. Invalid values are rejected atomically; own `undefined` keys leave stored values unchanged. Late titles match the safe reopen identity, so a different video or item on the same base URL cannot overwrite a saved title, and a withheld query or fragment does not match a homepage placeholder.
- **Interstitial resolution keeps trail parents.** A challenge resolved by a URL update inherits the pending tab's validated same-tab and opener-link parents, as the title-resolution path already did.
- **One connection target rule applies everywhere.** `recap.connections[].other` may reference only an existing group ID and never its own group. Save validation rejects other targets; normalization removes them; backup restore rejects malformed targets; fragment merges strip missing and self targets.
- **Saved-map restore matches save and normalization contracts.** `restoreMap` accepts omitted optional arrays (`notes`, `links`, `hidden`, `steps`, `expanded`), requires real positive integer times for fresh and backup events, preserves valid `tabId`, and preserves `ids` and `sourceIds` separately instead of unioning them. Restored maps stay valid and normalize idempotently. Complete backups round-trip option and section evidence without loss.
- **Usable backup rows are not reclassified by title.** `readDay` treats an explicit `failed: false` as usable even when the title looks like a browser challenge. Rows without an explicit flag still use the interstitial title check.
- **Core analysis is bounded and safe for legacy data.** `analyzeDay` keeps validated research `recap.options` and bounds optional event metadata. `readDay` rounds times before validation, falls back from invalid `time_usec` to a valid time, and rejects zero or out-of-range rounded values. Correction records use null-prototype maps so a crafted `__proto__` key cannot alter visits.
- **Workspace mutations keep maps valid.** Theme merge remaps hidden link keys through the merge map, drops self and dangling pairs, deduplicates, and enforces the hidden limit. Removing a note clears it from `expanded`. Link dismissal deduplicates and enforces the limit. `workspaceSaveProblem` now rejects invalid, duplicate, dangling, self, or over-limit hidden links and invalid expanded targets before the web save path writes to storage.
- **Hash imports do not discard drafts.** If a dialog is open or analysis is running, a `#captured` or `#sample` hash keeps a pending request, shows a clear notice, and retries after the dialog closes instead of replacing the dialog or silently skipping the import. Dragging a theme with an expanded branch moves its unpinned child nodes and edges; pinned children stay fixed.
- **Tooling, server, and package checks fail closed.** Packaging and release reject symlinks in any output-path ancestor before deleting or writing files, so a symlinked `dist` or `THREAD_PACKAGE_OUT` path cannot touch files outside the repository. The HTML scanner handles abrupt (`<!-->`, `<!--->`) and bang-closed (`--!>`) comments, loaded `object[data]`, `video[poster]`, `source`/`embed` sources, and SVG `image`/`use` references, while treating `area` and canonical/alternate links as navigation. Module asset scanning recognizes optional `import.meta` forms and `.href` chains without matching string literals. Manifest policy requires non-empty `name` and `version`, a background service worker, and `minimum_chrome_version` of 109 or newer. Packaged `.js` files are syntax-checked in an explicit module context. Both benchmark runners honor an explicit `timeOffset: 0`. Adversarial scoring asserts that a wrong expected group count alone sets `groupCountOk` and `strictPass` false while leaving `pass` true.
- **Baselines stay unchanged.** Development benchmark remains 121 total, 21 failed, and 100 passed with `strictPass` 99, `groupCountOk` 112, and 0 invariant failures. Held-out remains 25 total, 0 failed, `strictFailed 1`, and `missing 1` (`academic-transformers`). No scenario, threshold, or existing privacy assertion was weakened.

Accepted or deferred items:

- Non-Wikimedia Croatian-language `hr.*` subdomains remain conservatively blocked because `hr` is also a private HR host label. Allowing them without reopening HR portals needs a structural public-suffix/language rule.
- `validSavedMap` requires `facts[].ids`, so a raw legacy fact with only `sourceIds` fails validation until `normalizeStoredMap` repairs it. The UI normalizes maps before saving. `restoreMap` accepts and repairs both aliases.
- `validSavedMap` still accepts duplicate hidden-link keys, while the UI save guard rejects them and normalization/restore deduplicate them. No UI path creates duplicates after the round-8 fixes.
- The release-side symlink output guard is verified by temp-fixture probe and shares `outputPathProblems` with packaging; the automated symlink-output fixture lives in the package-side tooling regressions.
- Root historical notes and old result JSON files remain documentation debt. CI action pinning, timeouts, concurrency policy, drag-and-drop import, per-visit delete, and a browser DOM test harness remain future work.
- Performance was not rerun in round 8, and no speed claim is made.
- The development runner still matches duplicate-URL rows by first canonical URL when fixtures lack times, and the held-out legacy pass rule still does not count missing rows; both are documented harness gaps and the baselines are intentionally unchanged.

## Implemented by audit area

| Audit area | Main outcomes |
| --- | --- |
| Extension | Word-split private captures; excluded-host session scrub and fail-closed rich-off cleanup; strict settings validation and sender check; safe reopen identity for late titles; URL-resolved interstitial parents; group-only non-self connection validation. |
| Core | Activity/dashboard/member capture blocks; `.hr`/`.chat` TLD and underscore host fixes; bounded analysis metadata; research `recap.options`; rounded and validated times with `time_usec` fallback and explicit usable flags; null-prototype corrections; fragment merge connection cleanup. |
| UI and contracts | Optional restore arrays and strict event times; separate reference aliases and `tabId` round-trip; usable interstitial-titled backups; hidden/expanded/workspace save guards; merge/dismiss/remove-note cleanup; draft-safe hash imports; expanded drag children. |
| Reliability and tooling | Symlinked output-ancestor containment; HTML comment, attribute, and SVG scanning; optional `import.meta` asset forms; required manifest fields and Chrome 109 floor; explicit ESM syntax check; nullish `timeOffset`; wrong-group-count adversarial assertion. |
| Documentation | README and eval README updated for capture, settings/session, map contracts, scanners, packaging, and audit links; round-8 fix and verification logs added. |

## Independent verification and iteration

- Four fresh audit agents inspected the current code at `494df61` without implementation context and wrote the round-8 reports with probe evidence.
- Three fresh verifiers reviewed the integrated fixes against the audit reports. They confirmed the main fixes and baselines, and found residual defects: generic dashboard hosts and additional health member portals; all-uppercase compound private paths; non-Wikimedia `hr.*` overblock (accepted); minimal valid maps failing backup restore when optional `hidden` was omitted; restore accepting string/null event times; alias union drift; and missing optional computed `import.meta` forms plus SVG `xlink:href` scanning.
- Follow-up fixes added compound names and dashboard/member blocks, made optional restore arrays and time types strict, preserved reference aliases separately with idempotent normalization, added optional `import.meta` and SVG reference scanning, and extended regressions.
- A fresh follow-up verifier rechecked all residual fixes with independent probes and ran the serialized full gate, development runner, and held-out runner. It found no blocking defect and confirmed all baselines.

## Verification evidence

- [round8-verification.md](round8-verification.md): independent verification report with commands and results.
- Green gate: `npm test` exit 0; check 55 modules, 145 local imports, 11 HTML assets, 4 JSON files, 7 manifest assets, model assets OK; extension checks passed; held-out `25 failed 0 strictFailed 1 missing 1`; all 16 regression scripts passed; release checks passed with a 46-file package.
- Development benchmark: `node eval/runner.mjs` exits 1 with 121 total, 21 failed, 100 passed, `strictPass 99`, `groupCountOk 112`, and 0 invariant failures.
- Regressions: core 55 checks; UI 39 checks; extension, tooling, adversarial, privacy, and release checks include the new round-8 fixtures and probes.

## Known gaps

- No Chromium or Chrome binary is available. Real service-worker lifecycle, alarms, storage quota/session behavior, popup, welcome, and Projects rendering, permission prompts, IndexedDB UI, touch gestures, modal focus, hash navigation, and visual layout were not executed. No browser-runtime or visual claim is verified.
- GitHub Actions CI and Node 20, 21, and 22 were not run locally. Local checks used Node 24.22.1 and npm 11.19.1.
- The development benchmark keeps its 21 documented failures in unchanged scenarios.
- Performance was not rerun, and no speed claim is made.
